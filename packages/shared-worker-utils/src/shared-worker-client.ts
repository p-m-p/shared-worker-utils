import { MESSAGE_TYPES } from './constants'
import { Logger } from './logger'
import type { SharedWorkerClientOptions } from './types'

/**
 * Client-side SharedWorker connection manager
 * Handles visibility tracking, ping/pong responses, and cleanup
 * @template TMessage - The type of application messages (non-internal messages)
 */
export class SharedWorkerClient<TMessage = unknown> extends Logger {
  private port!: MessagePort
  private portController!: AbortController
  private createWorker?: () => SharedWorker
  private onMessage: (message: TMessage) => void
  private isTabVisible: boolean
  private abortController = new AbortController()

  private handleMessage = (event: MessageEvent): void => {
    const message = event.data as { type?: string }

    // Handle internal ping messages
    if (message.type === MESSAGE_TYPES.PING) {
      this.log('Received ping from SharedWorker, sending pong', 'debug')
      this.sendInternal(MESSAGE_TYPES.PONG)
      return
    }

    // Filter out other internal messages
    if (
      message.type &&
      Object.values(MESSAGE_TYPES).includes(
        message.type as (typeof MESSAGE_TYPES)[keyof typeof MESSAGE_TYPES]
      )
    ) {
      return
    }

    // Pass non-internal messages to the consumer
    this.onMessage(event.data as TMessage)
  }

  private handleVisibilityChange = (): void => {
    const newVisibility = this.getDocumentVisibility()

    if (newVisibility === this.isTabVisible) {
      return
    }

    this.isTabVisible = newVisibility
    this.log('Tab visibility changed', 'info', {
      visible: this.isTabVisible,
    })

    this.sendInternal(MESSAGE_TYPES.VISIBILITY_CHANGE, {
      visible: this.isTabVisible,
    })
  }

  private handlePageHide = (event: PageTransitionEvent): void => {
    // A page entering the bfcache can come back. Without a way to create a
    // new worker, stay connected so the page still works when it's restored.
    if (event.persisted && !this.createWorker) return

    this.closePort()
  }

  private handlePageShow = (event: PageTransitionEvent): void => {
    if (!event.persisted || !this.createWorker) return

    this.log('Page restored from bfcache, reconnecting', 'info')
    this.connect(this.createWorker())
    this.isTabVisible = this.getDocumentVisibility()
    this.sendInternal(MESSAGE_TYPES.VISIBILITY_CHANGE, {
      visible: this.isTabVisible,
    })
  }

  /**
   * @param worker - The SharedWorker to connect to, or a function that creates
   * one. With a function, the client reconnects when the page is restored from
   * the back/forward cache.
   */
  constructor(
    worker: SharedWorker | (() => SharedWorker),
    options: SharedWorkerClientOptions<TMessage>
  ) {
    super()
    this.onMessage = options.onMessage
    this.onLog = options.onLog
    this.isTabVisible = this.getDocumentVisibility()

    if (typeof worker === 'function') {
      this.createWorker = worker
      this.connect(worker())
    } else {
      this.connect(worker)
    }

    this.setupVisibilityHandler()
    this.setupPageTransitionHandlers()

    this.log('Connected to SharedWorker', 'info')
    this.log('Tab visibility initialized', 'info', {
      visible: this.isTabVisible,
    })
  }

  /**
   * Get current document visibility state
   */
  private getDocumentVisibility(): boolean {
    return !document.hidden
  }

  /**
   * Send an internal message to the SharedWorker
   */
  private sendInternal(type: string, data?: Record<string, unknown>): void {
    this.send({ type, ...data })
  }

  /**
   * Connect to a worker's port and listen for its messages
   */
  private connect(worker: SharedWorker): void {
    this.port = worker.port
    this.portController = new AbortController()
    this.port.addEventListener('message', this.handleMessage, {
      signal: AbortSignal.any([
        this.abortController.signal,
        this.portController.signal,
      ]),
    })
    this.port.start()
  }

  /**
   * Tell the worker this client is leaving, then close the port
   */
  private closePort(): void {
    this.sendInternal(MESSAGE_TYPES.DISCONNECT)
    this.portController.abort()
    this.port.close()
  }

  private setupVisibilityHandler(): void {
    document.addEventListener('visibilitychange', this.handleVisibilityChange, {
      signal: this.abortController.signal,
    })
  }

  private setupPageTransitionHandlers(): void {
    window.addEventListener('pagehide', this.handlePageHide, {
      signal: this.abortController.signal,
    })
    window.addEventListener('pageshow', this.handlePageShow, {
      signal: this.abortController.signal,
    })
  }

  protected getLogPrefix(): string {
    return '[SharedWorkerClient]'
  }

  /**
   * Send a message to the SharedWorker
   */
  send(message: unknown): void {
    this.port.postMessage(message)
  }

  /**
   * Disconnect from the SharedWorker
   */
  disconnect(): void {
    this.sendInternal(MESSAGE_TYPES.DISCONNECT)
    this.destroy()
  }

  /**
   * Clean up event listeners and close the port
   */
  destroy(): void {
    this.abortController.abort()
    this.port.close()
    this.log('SharedWorkerClient destroyed', 'info')
  }

  /**
   * Check if the tab is currently visible
   */
  isVisible(): boolean {
    return this.isTabVisible
  }
}

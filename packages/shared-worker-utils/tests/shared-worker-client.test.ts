import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SharedWorkerClient } from '../src/shared-worker-client'

// Test message type
interface TestMessage {
  type: string
  data?: string
}

// Mock MessagePort for SharedWorker
class MockPort {
  private listeners = new Map<string, (event: MessageEvent) => void>()
  private messages: unknown[] = []
  started = false
  closed = false

  postMessage(data: unknown) {
    this.messages.push(data)
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, listener)
  }

  start() {
    this.started = true
  }

  close() {
    this.closed = true
  }

  // Test helper to get last sent message
  getLastMessage() {
    return this.messages.at(-1)
  }

  // Test helper to get all messages
  getAllMessages() {
    return this.messages
  }

  // Test helper to simulate receiving a message
  simulateMessage(data: unknown) {
    const listener = this.listeners.get('message')
    if (listener) {
      listener({ data } as MessageEvent)
    }
  }
}

// Mock SharedWorker
class MockSharedWorker {
  port = new MockPort()
}

// Mock document
const mockDocument = {
  hidden: false,
  listeners: new Map<string, () => void>(),
  addEventListener(type: string, listener: () => void) {
    mockDocument.listeners.set(type, listener)
  },
  simulateVisibilityChange(isHidden: boolean) {
    mockDocument.hidden = isHidden
    const listener = mockDocument.listeners.get('visibilitychange')
    if (listener) {
      listener()
    }
  },
}

// Mock window
const mockWindow = {
  listeners: new Map<string, (event: PageTransitionEvent) => void>(),
  addEventListener(
    type: string,
    listener: (event: PageTransitionEvent) => void
  ) {
    mockWindow.listeners.set(type, listener)
  },
  simulatePageTransition(type: 'pagehide' | 'pageshow', isPersisted: boolean) {
    const listener = mockWindow.listeners.get(type)
    if (listener) {
      listener({ persisted: isPersisted } as PageTransitionEvent)
    }
  },
}

describe('SharedWorkerClient', () => {
  let mockWorker: MockSharedWorker
  let portWrapper: SharedWorkerClient<TestMessage>

  beforeEach(() => {
    mockWorker = new MockSharedWorker()
    // Override global document and window
    vi.stubGlobal('document', mockDocument)
    vi.stubGlobal('window', mockWindow)
    mockDocument.hidden = false
    mockDocument.listeners.clear()
    mockWindow.listeners.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('should initialize and start the port', () => {
    const onMessage = vi.fn()
    const onLog = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage, onLog }
    )

    expect(onLog).toHaveBeenCalledWith({
      message: '[SharedWorkerClient] Connected to SharedWorker',
      level: 'info',
    })
    expect(onLog).toHaveBeenCalledWith({
      message: '[SharedWorkerClient] Tab visibility initialized',
      level: 'info',
      context: { visible: true },
    })
  })

  it('should report correct initial visibility', () => {
    mockDocument.hidden = true
    const onMessage = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage }
    )

    expect(portWrapper.isVisible()).toBe(false)
  })

  it('should respond to ping messages with pong', () => {
    const onMessage = vi.fn()
    const onLog = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage, onLog }
    )

    mockWorker.port.simulateMessage({ type: '@shared-worker-utils/ping' })

    const lastMessage = mockWorker.port.getLastMessage()
    expect(lastMessage).toEqual({ type: '@shared-worker-utils/pong' })
    expect(onLog).toHaveBeenCalledWith({
      message:
        '[SharedWorkerClient] Received ping from SharedWorker, sending pong',
      level: 'debug',
    })
  })

  it('should pass non-internal messages to onMessage callback', () => {
    const onMessage = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage }
    )

    const testMessage = { type: 'test', data: 'hello' }
    mockWorker.port.simulateMessage(testMessage)

    expect(onMessage).toHaveBeenCalledWith(testMessage)
  })

  it('should filter out internal messages', () => {
    const onMessage = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage }
    )

    // Send various internal messages
    mockWorker.port.simulateMessage({ type: '@shared-worker-utils/ping' })
    mockWorker.port.simulateMessage({ type: '@shared-worker-utils/pong' })
    mockWorker.port.simulateMessage({
      type: '@shared-worker-utils/client-count',
      total: 2,
      active: 1,
    })
    mockWorker.port.simulateMessage({
      type: '@shared-worker-utils/visibility-change',
      visible: true,
    })
    mockWorker.port.simulateMessage({ type: '@shared-worker-utils/disconnect' })

    // onMessage should not have been called for any internal messages
    expect(onMessage).not.toHaveBeenCalled()
  })

  it('should send messages via send()', () => {
    const onMessage = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage }
    )

    const testMessage = { type: 'custom', data: 'test' }
    portWrapper.send(testMessage)

    const lastMessage = mockWorker.port.getLastMessage()
    expect(lastMessage).toEqual(testMessage)
  })

  it('should send visibility change when tab becomes hidden', () => {
    const onMessage = vi.fn()
    const onLog = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage, onLog }
    )

    // Clear initial messages
    mockWorker.port.getAllMessages().length = 0

    // Simulate tab becoming hidden
    mockDocument.simulateVisibilityChange(true)

    const lastMessage = mockWorker.port.getLastMessage()
    expect(lastMessage).toEqual({
      type: '@shared-worker-utils/visibility-change',
      visible: false,
    })
    expect(portWrapper.isVisible()).toBe(false)
    expect(onLog).toHaveBeenCalledWith({
      message: '[SharedWorkerClient] Tab visibility changed',
      level: 'info',
      context: { visible: false },
    })
  })

  it('should send visibility change when tab becomes visible', () => {
    mockDocument.hidden = true
    const onMessage = vi.fn()
    const onLog = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage, onLog }
    )

    expect(portWrapper.isVisible()).toBe(false)

    // Clear initial messages
    mockWorker.port.getAllMessages().length = 0

    // Simulate tab becoming visible
    mockDocument.simulateVisibilityChange(false)

    const lastMessage = mockWorker.port.getLastMessage()
    expect(lastMessage).toEqual({
      type: '@shared-worker-utils/visibility-change',
      visible: true,
    })
    expect(portWrapper.isVisible()).toBe(true)
    expect(onLog).toHaveBeenCalledWith({
      message: '[SharedWorkerClient] Tab visibility changed',
      level: 'info',
      context: { visible: true },
    })
  })

  it('should not send visibility change if visibility does not actually change', () => {
    const onMessage = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage }
    )

    const initialMessageCount = mockWorker.port.getAllMessages().length

    // Simulate visibility change event but hidden state is the same
    mockDocument.simulateVisibilityChange(false)

    expect(mockWorker.port.getAllMessages().length).toBe(initialMessageCount)
  })

  it('should not listen for beforeunload', () => {
    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage: vi.fn() }
    )

    expect(mockWindow.listeners.has('beforeunload')).toBe(false)
  })

  it('should disconnect when the page unloads', () => {
    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage: vi.fn() }
    )

    mockWindow.simulatePageTransition('pagehide', false)

    expect(mockWorker.port.getLastMessage()).toEqual({
      type: '@shared-worker-utils/disconnect',
    })
    expect(mockWorker.port.closed).toBe(true)
  })

  it('should stay connected when the page enters the bfcache and it cannot reconnect', () => {
    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage: vi.fn() }
    )
    const messageCount = mockWorker.port.getAllMessages().length

    mockWindow.simulatePageTransition('pagehide', true)

    expect(mockWorker.port.getAllMessages()).toHaveLength(messageCount)
    expect(mockWorker.port.closed).toBe(false)
  })

  describe('with a worker factory', () => {
    let workers: MockSharedWorker[]
    const createWorker = () => {
      const worker = new MockSharedWorker()
      workers.push(worker)
      return worker as unknown as SharedWorker
    }

    beforeEach(() => {
      workers = []
    })

    it('should connect to the worker the factory creates', () => {
      const onMessage = vi.fn()
      portWrapper = new SharedWorkerClient(createWorker, { onMessage })

      workers[0].port.simulateMessage({ type: 'test', data: 'hello' })

      expect(workers).toHaveLength(1)
      expect(workers[0].port.started).toBe(true)
      expect(onMessage).toHaveBeenCalledWith({ type: 'test', data: 'hello' })
    })

    it('should disconnect when the page enters the bfcache', () => {
      portWrapper = new SharedWorkerClient(createWorker, { onMessage: vi.fn() })

      mockWindow.simulatePageTransition('pagehide', true)

      expect(workers[0].port.getLastMessage()).toEqual({
        type: '@shared-worker-utils/disconnect',
      })
      expect(workers[0].port.closed).toBe(true)
    })

    it('should reconnect with a new worker when the page is restored from the bfcache', () => {
      const onMessage = vi.fn()
      portWrapper = new SharedWorkerClient(createWorker, { onMessage })

      mockDocument.simulateVisibilityChange(true)
      mockWindow.simulatePageTransition('pagehide', true)
      mockWindow.simulatePageTransition('pageshow', true)
      workers[1].port.simulateMessage({ type: 'test', data: 'restored' })
      portWrapper.send({ type: 'custom' })

      expect(workers).toHaveLength(2)
      expect(workers[1].port.started).toBe(true)
      expect(workers[1].port.getAllMessages()).toEqual([
        { type: '@shared-worker-utils/visibility-change', visible: false },
        { type: 'custom' },
      ])
      expect(onMessage).toHaveBeenCalledWith({ type: 'test', data: 'restored' })
    })

    it('should not reconnect on a pageshow that is not from the bfcache', () => {
      portWrapper = new SharedWorkerClient(createWorker, { onMessage: vi.fn() })

      mockWindow.simulatePageTransition('pageshow', false)

      expect(workers).toHaveLength(1)
    })
  })

  it('should send disconnect message when disconnect() is called', () => {
    const onMessage = vi.fn()

    portWrapper = new SharedWorkerClient(
      mockWorker as unknown as SharedWorker,
      { onMessage }
    )

    portWrapper.disconnect()

    const lastMessage = mockWorker.port.getLastMessage()
    expect(lastMessage).toEqual({ type: '@shared-worker-utils/disconnect' })
  })

  it('should work without onLog callback', () => {
    const onMessage = vi.fn()

    expect(() => {
      portWrapper = new SharedWorkerClient(
        mockWorker as unknown as SharedWorker,
        { onMessage }
      )
    }).not.toThrow()
  })
})

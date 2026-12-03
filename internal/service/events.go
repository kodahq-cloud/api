package service

import "sync"

var (
	eventEmitterMu sync.RWMutex
	eventEmitter   func(name string, data any)
)

// SetEventEmitter registers the function used to push events to the frontend.
// It is wired to the Wails v3 application event bus at startup.
func SetEventEmitter(fn func(name string, data any)) {
	eventEmitterMu.Lock()
	defer eventEmitterMu.Unlock()
	eventEmitter = fn
}

// emitEvent sends an event to the frontend; it is a no-op until an emitter is registered.
func emitEvent(name string, data any) {
	eventEmitterMu.RLock()
	fn := eventEmitter
	eventEmitterMu.RUnlock()
	if fn != nil {
		fn(name, data)
	}
}

// errors.ts
// The real app gets errors back from the server as HTTP responses. In the demo the
// "server" is just functions in fakeServer.ts, so they throw this error instead.
// It keeps the same status codes (400, 403, 404, 409, 422) so the screens behave
// the same way and show the same messages.

export class ApiError extends Error {
  status: number
  body: unknown

  constructor(status: number, message: string, body?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

export function badRequest(message: string): never {
  throw new ApiError(400, message, { error: message })
}

export function forbidden(): never {
  throw new ApiError(403, "You don't have permission to do that.")
}

export function notFound(message = 'Not found — it may have been removed.'): never {
  throw new ApiError(404, message, { error: message })
}

export function conflict(message: string): never {
  throw new ApiError(409, message, { error: message })
}

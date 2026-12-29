export class AuthTimeoutError extends Error {
  readonly code: string
  constructor(message: string, code = 'auth/timeout') {
    super(message)
    this.name = 'AuthTimeoutError'
    this.code = code
  }
}

export function authErrorCode(err: unknown): string {
  if (!err || typeof err !== 'object') return ''
  const code = (err as { code?: unknown }).code
  return typeof code === 'string' ? code : ''
}

export async function withAuthTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: number | undefined
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = window.setTimeout(() => {
          reject(new AuthTimeoutError(message))
        }, ms)
      }),
    ])
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}

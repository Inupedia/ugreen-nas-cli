import { OpenCLIError } from '../errors.js'
import { SOCKET } from '../sockets.js'
import { ApiBase } from './base.js'

const SVC = 'search.Search'

export class SearchApi extends ApiBase {
  titleStream(request: Record<string, unknown>, timeoutMs?: number) {
    return this.client.callStream(SOCKET.SEARCH, SVC, 'CreateTitleStreamTask', request, timeoutMs)
  }

  /** Yield title-search frames as each WebSocket DATA frame arrives. */
  async *iterate(request: Record<string, unknown>, options: { timeoutMs?: number; signal?: AbortSignal } = {}) {
    if (options.signal?.aborted) throw new OpenCLIError('The search was aborted', { code: 'aborted' })
    yield* this.client.iterateStream(SOCKET.SEARCH, SVC, 'CreateTitleStreamTask', request, options)
  }
}

import { OpenCLIError } from '../errors.js'
import { SOCKET } from '../sockets.js'
import { ApiBase } from './base.js'

const SVC = 'search.Search'

export class SearchApi extends ApiBase {
  titleStream(request: Record<string, unknown>, timeoutMs?: number) {
    return this.client.callStream(SOCKET.SEARCH, SVC, 'CreateTitleStreamTask', request, timeoutMs)
  }

  /**
   * Yield title-search frames. The current transport collects the WebSocket response
   * before the first yield, so this does not yet apply backpressure to the NAS.
   */
  async *iterate(request: Record<string, unknown>, options: { timeoutMs?: number; signal?: AbortSignal } = {}) {
    if (options.signal?.aborted) throw new OpenCLIError('The search was aborted', { code: 'aborted' })
    const frames = await this.titleStream(request, options.timeoutMs)
    for (const frame of frames) {
      if (options.signal?.aborted) throw new OpenCLIError('The search was aborted', { code: 'aborted' })
      yield frame
    }
  }
}

import { SOCKET } from '../sockets.js'
import { ApiBase } from './base.js'

const SVC = 'search.Search'

export class SearchApi extends ApiBase {
  titleStream(request: Record<string, unknown>, timeoutMs?: number) {
    return this.client.callStream(SOCKET.SEARCH, SVC, 'CreateTitleStreamTask', request, timeoutMs)
  }
}

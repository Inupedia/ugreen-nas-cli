import type { UgreenNasClient } from '../client.js'

export abstract class ApiBase {
  protected readonly client: UgreenNasClient
  constructor(client: UgreenNasClient) {
    this.client = client
  }
}

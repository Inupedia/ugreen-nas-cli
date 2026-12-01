export type ProtoField = {
  name: string
  number: number
  type: string
  typeName?: string
  repeated?: boolean
  jsonName?: string
}

export type ProtoMessage = {
  fields?: ProtoField[]
  mapEntry?: boolean
}

export type ProtoMethod = {
  input: string
  output: string
  clientStreaming?: boolean
  serverStreaming?: boolean
}

export type ProtoService = {
  methods?: Record<string, ProtoMethod>
}

export type ProtoCatalog = {
  files?: unknown
  messages?: Record<string, ProtoMessage>
  enums?: Record<string, string[]>
  services?: Record<string, ProtoService>
}

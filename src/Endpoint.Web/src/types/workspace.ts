export type Method = 'GET'|'POST'|'PUT'|'PATCH'|'DELETE'|'HEAD'|'OPTIONS'
export interface RequestDraft { id: string; name: string; method: Method; url: string; description: string; body?: string }
export interface Health { status: string; service: string; version: string; database: string; checkedAt: string }
export type Theme = 'dark'|'light'
export type Workspace = 'rest'|'mcp'

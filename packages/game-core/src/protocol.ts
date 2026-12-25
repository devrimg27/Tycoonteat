/**
 * Which app and server understand each other. The server refuses an app that speaks another
 * protocol, so an old app never reads a game it does not know: it updates itself first.
 */
import { SCHEMA_VERSION } from './newGame';

/** Raise when an API answer or request changes in a way older apps cannot handle. */
export const API_REVISION = 1;

/** Every new game schema is a new protocol by itself. */
export const PROTOCOL = protocolOf(SCHEMA_VERSION, API_REVISION);

/** The request header an app names its protocol in. */
export const PROTOCOL_HEADER = 'x-protocol';

export function protocolOf(schema: number, revision: number): number {
  return schema * 1_000 + revision;
}

export type ProtocolCheck = 'same' | 'app-old' | 'server-old';

/** Compares the protocol an app sent with this server's; one that is not a number is old. */
export function checkProtocol(sent: string, own: number = PROTOCOL): ProtocolCheck {
  const value = /^\d{1,9}$/.test(sent) ? Number(sent) : 0;
  if (value === own) return 'same';
  return value < own ? 'app-old' : 'server-old';
}

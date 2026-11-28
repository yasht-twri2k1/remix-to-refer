import { GraphQLError } from 'graphql';

/** Typed, user-facing error. Yoga passes these through; anything else is masked as INTERNAL_SERVER_ERROR. */
export function userError(code: string, message: string, extra: Record<string, unknown> = {}): GraphQLError {
  return new GraphQLError(message, { extensions: { code, ...extra } });
}

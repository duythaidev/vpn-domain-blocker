export {
  normalizeDomain,
  normalizeQueriedHostname,
  tryNormalizeDomain,
  NORMALIZE_MESSAGES,
} from './normalize';
export type { NormalizeErrorCode, NormalizeResult } from './normalize';

export { DomainMatcher, findShadowingRule } from './matcher';
export type { MatchKind, MatchResult } from './matcher';

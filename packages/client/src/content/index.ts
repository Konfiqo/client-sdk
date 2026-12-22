// @konfiqo/client/content: an app's published content (layouts, posts,
// pages, stories and banner slots) through the app gateway, for guests and
// signed-in customers, with preview of drafts by token.
export {
  CONTENT_POSTS_MAX_LIMIT,
  DEFAULT_GATEWAY_URL,
  createContentClient,
} from './client';
export type {
  ContentCallOptions,
  ContentClient,
  ContentClientOptions,
  ContentPostsParams,
  ContentPreviewChange,
} from './client';
export {
  CONTENT_INVALID_QUERY,
  CONTENT_NOT_FOUND,
  CONTENT_PREVIEW_INVALID,
  CONTENT_PREVIEW_UNAVAILABLE,
  ContentError,
  isContentError,
} from './errors';
export type { ContentClientErrorKey, ContentErrorKey } from './errors';
export type {
  Banner,
  BannerSlot,
  Block,
  ContentLocale,
  Layout,
  LayoutBlock,
  Media,
  Page,
  Post,
  PostList,
  PostSummary,
  Span,
  Story,
} from './types';

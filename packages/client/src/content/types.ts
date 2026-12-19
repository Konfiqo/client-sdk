// The JSON of the content read API (`/v1/content`), camelCase as the content
// service answers it.

/** A locale the content API serves. */
export type ContentLocale = 'tr' | 'en';

/**
 * An image or a video. `url` is the gateway's media URL
 * (`<gateway>/v1/content/media/<ref>`), which redirects to the file: load it
 * as is, with no header of your own.
 */
export type Media = { url: string; kind: 'image' | 'video' };

/** A run of text with its marks. */
export type Span = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  link?: string;
};

/** One block of rich text. */
export type Block =
  | { type: 'paragraph'; spans: Span[] }
  | { type: 'heading'; level: 2 | 3; spans: Span[] }
  | { type: 'list'; ordered: boolean; items: Span[][] }
  | { type: 'quote'; spans: Span[]; source?: string }
  | { type: 'image'; media: Media; alt: string; caption?: string }
  /** `url`: an https YouTube or Vimeo URL only. */
  | { type: 'video'; media?: Media; url?: string }
  | { type: 'divider' }
  | { type: 'embed'; name: string; props: Record<string, unknown> };

/** A post in a list (no body). */
export type PostSummary = {
  id: string;
  slug: string;
  locale: string;
  title: string;
  summary: string;
  coverImage: Media | null;
  tags: string[];
  /** The scheduled publish time when set, otherwise the creation time (RFC 3339). */
  publishedAt: string;
};

/** One post with its body. */
export type Post = PostSummary & {
  body: Block[];
  metaDescription: string | null;
};

/** A page (for example a legal text), by its key. */
export type Page = {
  id: string;
  key: string;
  locale: string;
  title: string;
  body: Block[];
  metaDescription: string | null;
};

/** A story. */
export type Story = {
  id: string;
  title: string;
  media: Media;
  durationSeconds: number;
  link: string | null;
  linkLabel: string | null;
  sponsor: { name: string; logo: Media | null } | null;
};

/** One banner of a slot. */
export type Banner = {
  id: string;
  image: Media;
  link: string | null;
  altText: string;
  sponsorName: string | null;
};

/** A banner slot. A `random` slot is shuffled per answer. */
export type BannerSlot = {
  key: string;
  name: string;
  rotation: 'ordered' | 'random';
  banners: Banner[];
};

/** One block of a layout, resolved. */
export type LayoutBlock = { id: string } & (
  | { type: 'stories'; items: Story[] }
  | { type: 'posts'; title: string | null; items: PostSummary[] }
  | { type: 'banner-slot'; slot: BannerSlot | null }
  | { type: 'post'; item: PostSummary | null }
  | { type: 'page'; item: Page | null }
  | { type: 'external'; name: string; props: Record<string, unknown> }
);

/** A screen layout, by its key. */
export type Layout = { key: string; locale: string; blocks: LayoutBlock[] };

/**
 * A page of posts, newest first; `nextCursor` is `null` on the last. The
 * next page is `posts({ ...sameParams, cursor: nextCursor })`.
 */
export type PostList = { items: PostSummary[]; nextCursor: string | null };

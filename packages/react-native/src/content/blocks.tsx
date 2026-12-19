import type { Block, Span } from '@konfiqo/client/content';
import type { ComponentType, ReactElement } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import type { StyleProp } from 'react-native';

/** The block of type `T`. */
export type BlockOf<T extends Block['type']> = Extract<Block, { type: T }>;

/** Props of the component that renders a block of type `T`. */
export interface BlockProps<T extends Block['type']> {
  block: BlockOf<T>;
  /** Called with the URL of a tapped link span or video; see `ContentBody`. */
  onLink?: (url: string) => void;
}

/** Props of an embed component: the embed block's `name` and `props`. */
export interface EmbedProps {
  name: string;
  props: Record<string, unknown>;
  onLink?: (url: string) => void;
}

/**
 * The components `ContentBody` renders, one per block type. Embeds are
 * looked up by name in `embeds` (for example `'commerce.product'`); an embed
 * whose name has no component renders nothing.
 */
export interface BlockComponents {
  paragraph: ComponentType<BlockProps<'paragraph'>>;
  heading: ComponentType<BlockProps<'heading'>>;
  list: ComponentType<BlockProps<'list'>>;
  quote: ComponentType<BlockProps<'quote'>>;
  image: ComponentType<BlockProps<'image'>>;
  video: ComponentType<BlockProps<'video'>>;
  divider: ComponentType<BlockProps<'divider'>>;
  embeds: Readonly<Record<string, ComponentType<EmbedProps>>>;
}

/** The props of `expo-image`'s `Image` this package passes. */
interface ExpoImageProps {
  source: { uri: string };
  style?: StyleProp;
  contentFit?: 'contain' | 'cover';
  accessible?: boolean;
  accessibilityLabel?: string;
}
type ExpoImage = ComponentType<ExpoImageProps>;

/** The `Image` export of a loaded `expo-image` module, else `null`. */
export function expoImageOf(mod: unknown): ExpoImage | null {
  const image = (mod as { Image?: unknown } | null)?.Image;
  return typeof image === 'function' ||
    (typeof image === 'object' && image !== null)
    ? (image as ExpoImage)
    : null;
}

// `expo-image` is an optional peer: used when the app has it, otherwise the
// React Native `Image`. The `require` stays lexically inside `try` so Metro
// (`allowOptionalDependencies`, on in the React Native and Expo defaults)
// bundles an app without it; the `react-native` export condition serves
// Metro the CommonJS build, where the call is a plain `require`.
let expoImageModule: unknown = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  expoImageModule = require('expo-image');
} catch {
  expoImageModule = null;
}

const styles = {
  block: { marginBottom: 12 },
  paragraph: { fontSize: 16, lineHeight: 24 },
  heading2: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  heading3: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  listItem: { flexDirection: 'row' },
  listMarker: { fontSize: 16, lineHeight: 24, minWidth: 24 },
  listText: { flex: 1, fontSize: 16, lineHeight: 24 },
  quote: { borderLeftWidth: 3, borderLeftColor: '#ccc', paddingLeft: 12 },
  quoteText: { fontSize: 16, lineHeight: 24, fontStyle: 'italic' },
  quoteSource: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  image: { width: '100%', aspectRatio: 16 / 9 },
  caption: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  poster: {
    width: '100%',
    aspectRatio: 16 / 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000',
  },
  play: { color: '#fff', fontSize: 40 },
  divider: { height: 1, backgroundColor: '#ddd' },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  link: { textDecorationLine: 'underline' },
} as const;

/** Schemes a link span may never hand to `onLink` (compared lowercased). */
const REFUSED_SCHEMES: ReadonlySet<string> = new Set([
  'javascript',
  'data',
  'vbscript',
  'file',
  'blob',
  'about',
  'intent',
  'content',
  'ws',
  'wss',
  'ftp',
  'view-source',
]);

/** `scheme:rest` with a non-empty rest; the lowercased scheme, else `null`. */
function schemeOf(url: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*):(.+)$/is.exec(url.trim());
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Whether a link span's URL may go to `onLink`: it parses as `scheme:` plus
 * the rest and its scheme (trimmed, any case) is not one of `javascript`,
 * `data`, `vbscript`, `file`, `blob`, `about`, `intent`, `content`, `ws`,
 * `wss`, `ftp` or `view-source`. `http`, `https`, `mailto`, `tel` and app
 * schemes pass. The content service validates links too; this is a second
 * check, not the only one.
 */
export function isSafeLink(url: string): boolean {
  const scheme = schemeOf(url);
  return scheme !== null && !REFUSED_SCHEMES.has(scheme);
}

/**
 * Whether a media URL may be loaded (an image) or go to `onLink` (an
 * uploaded video): http(s) only.
 */
export function isSafeMediaUrl(url: string): boolean {
  const scheme = schemeOf(url);
  return scheme === 'http' || scheme === 'https';
}

/** The hosts a video block `url` may name (the content service's list). */
const VIDEO_HOSTS: ReadonlySet<string> = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'vimeo.com',
  'www.vimeo.com',
  'player.vimeo.com',
]);

/**
 * Whether a video block `url` may go to `onLink`: https, no user info, and
 * exactly one of the YouTube or Vimeo hosts the content service accepts
 * (`youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be`,
 * `vimeo.com`, `www.vimeo.com`, `player.vimeo.com`). Parsed without `URL`,
 * which React Native does not fully implement.
 */
export function isVideoLinkUrl(url: string): boolean {
  // No whitespace or control characters anywhere, as on the server.
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return false;
  const m = /^https:\/\/([^/?#]*)(?:[/?#]|$)/i.exec(url);
  if (!m) return false;
  const authority = m[1]!;
  if (authority.includes('@')) return false;
  const host = authority.replace(/:\d*$/, '').toLowerCase();
  return VIDEO_HOSTS.has(host);
}

/** Props of {@link Spans}. */
export interface SpansProps {
  spans: readonly Span[];
  /** Called with a tapped link span's URL; see `ContentBodyProps.onLink`. */
  onLink?: (url: string) => void;
}

/**
 * A run of spans as nested `Text`, for use inside a `Text`: bold, italic and
 * link marks. A link span whose URL passes {@link isSafeLink} is pressable
 * (role `link`) and calls `onLink`; without `onLink` it is plain underlined
 * text, and with a refused URL plain text.
 */
export function Spans({ spans, onLink }: SpansProps): ReactElement {
  return (
    <>
      {spans.map((span, i) => {
        const link = span.link;
        // A refused link is plain text, not styled as a link.
        const safe = link !== undefined && isSafeLink(link);
        const style = [
          span.bold && styles.bold,
          span.italic && styles.italic,
          safe && styles.link,
        ];
        return link !== undefined && safe && onLink ? (
          <Text
            key={i}
            style={style}
            accessibilityRole="link"
            onPress={() => onLink(link)}
          >
            {span.text}
          </Text>
        ) : (
          <Text key={i} style={style}>
            {span.text}
          </Text>
        );
      })}
    </>
  );
}

function Paragraph({ block, onLink }: BlockProps<'paragraph'>) {
  return (
    <Text style={[styles.block, styles.paragraph]}>
      <Spans spans={block.spans} onLink={onLink} />
    </Text>
  );
}

function Heading({ block, onLink }: BlockProps<'heading'>) {
  return (
    <Text
      accessibilityRole="header"
      style={[
        styles.block,
        block.level === 2 ? styles.heading2 : styles.heading3,
      ]}
    >
      <Spans spans={block.spans} onLink={onLink} />
    </Text>
  );
}

function List({ block, onLink }: BlockProps<'list'>) {
  return (
    <View style={styles.block}>
      {block.items.map((item, i) => (
        <View key={i} style={styles.listItem}>
          <Text style={styles.listMarker}>
            {block.ordered ? `${i + 1}.` : '•'}
          </Text>
          <Text style={styles.listText}>
            <Spans spans={item} onLink={onLink} />
          </Text>
        </View>
      ))}
    </View>
  );
}

function Quote({ block, onLink }: BlockProps<'quote'>) {
  return (
    <View style={[styles.block, styles.quote]}>
      <Text style={styles.quoteText}>
        <Spans spans={block.spans} onLink={onLink} />
      </Text>
      {block.source ? (
        <Text style={styles.quoteSource}>— {block.source}</Text>
      ) : null}
    </View>
  );
}

/** Props of the image `contentImage` makes. */
interface ContentImageProps {
  uri: string;
  alt: string;
  style?: StyleProp;
}

/**
 * The image component: `expo-image`'s `Image` when given, else the React
 * Native `Image`. `uri` is the gateway media URL, which redirects to the file;
 * both follow the redirect.
 */
export function contentImage(
  expo: ExpoImage | null,
): ComponentType<ContentImageProps> {
  if (expo) {
    const Expo = expo;
    return function ContentImage({ uri, alt, style }: ContentImageProps) {
      return (
        <Expo
          source={{ uri }}
          style={[styles.image, style]}
          contentFit="contain"
          accessible
          accessibilityLabel={alt}
        />
      );
    };
  }
  return function ContentImage({ uri, alt, style }: ContentImageProps) {
    return (
      <Image
        source={{ uri }}
        style={[styles.image, style]}
        resizeMode="contain"
        accessible
        accessibilityRole="image"
        accessibilityLabel={alt}
      />
    );
  };
}

const ContentImage = contentImage(expoImageOf(expoImageModule));

function ImageBlock({ block }: BlockProps<'image'>) {
  // Only an http(s) media URL is loaded.
  if (!isSafeMediaUrl(block.media.url)) return null;
  return (
    <View style={styles.block}>
      <ContentImage uri={block.media.url} alt={block.alt} />
      {block.caption ? (
        <Text style={styles.caption}>{block.caption}</Text>
      ) : null}
    </View>
  );
}

/**
 * A tap-to-play poster. An uploaded video (`media`, an http(s) URL) and a
 * YouTube or Vimeo `url` (https, see {@link isVideoLinkUrl}) both go to
 * `onLink`: the app chooses the player. Without `onLink`, or with a refused
 * URL, the poster is not pressable.
 */
function Video({ block, onLink }: BlockProps<'video'>) {
  const url = block.media?.url ?? block.url;
  if (!url) return null;
  const allowed = block.media
    ? isSafeMediaUrl(block.media.url)
    : isVideoLinkUrl(url);
  const play = <Text style={styles.play}>▶</Text>;
  return onLink && allowed ? (
    <Pressable
      style={[styles.block, styles.poster]}
      accessibilityRole="button"
      accessibilityLabel="Video"
      onPress={() => onLink(url)}
    >
      {play}
    </Pressable>
  ) : (
    <View
      style={[styles.block, styles.poster]}
      accessible
      accessibilityLabel="Video"
    >
      {play}
    </View>
  );
}

function Divider() {
  return <View style={[styles.block, styles.divider]} />;
}

/**
 * The default components of `ContentBody`, for an override that wraps one:
 * `paragraph: (p) => <Box><defaultBlockComponents.paragraph {...p} /></Box>`.
 */
export const defaultBlockComponents: BlockComponents = {
  paragraph: Paragraph,
  heading: Heading,
  list: List,
  quote: Quote,
  image: ImageBlock,
  video: Video,
  divider: Divider,
  embeds: {},
};

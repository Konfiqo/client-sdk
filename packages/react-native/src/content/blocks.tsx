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

/** Props of {@link Spans}. */
export interface SpansProps {
  spans: readonly Span[];
  onLink?: (url: string) => void;
}

/**
 * A run of spans as nested `Text`, for use inside a `Text`: bold, italic and
 * link marks. A link span is pressable (role `link`) and calls `onLink`;
 * without `onLink` it is plain underlined text.
 */
export function Spans({ spans, onLink }: SpansProps): ReactElement {
  return (
    <>
      {spans.map((span, i) => {
        const style = [
          span.bold && styles.bold,
          span.italic && styles.italic,
          span.link !== undefined && styles.link,
        ];
        const link = span.link;
        return link !== undefined && onLink ? (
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
 * A tap-to-play poster. An uploaded video (`media`) and a YouTube or Vimeo
 * `url` both go to `onLink`: the app chooses the player. Without `onLink`
 * the poster is not pressable.
 */
function Video({ block, onLink }: BlockProps<'video'>) {
  const url = block.media?.url ?? block.url;
  if (!url) return null;
  const play = <Text style={styles.play}>▶</Text>;
  return onLink ? (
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

/** The default components of `ContentBody`. */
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

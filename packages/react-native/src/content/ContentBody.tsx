import type { Block } from '@konfiqo/client/content';
import type { ComponentType, ReactElement } from 'react';
import { View } from 'react-native';
import { defaultBlockComponents } from './blocks';
import type { BlockComponents, BlockProps } from './blocks';

/** The block types with one component each (`embed` goes by name). */
const COMPONENT_TYPES: ReadonlySet<string> = new Set([
  'paragraph',
  'heading',
  'list',
  'quote',
  'image',
  'video',
  'divider',
] satisfies Exclude<Block['type'], 'embed'>[]);

/**
 * The defaults with the defined overrides of the known keys: an override set
 * to `undefined` keeps the default, and other keys are ignored.
 */
function withOverrides(
  components: Partial<BlockComponents> | undefined,
): BlockComponents {
  const c: BlockComponents = { ...defaultBlockComponents };
  if (!components) return c;
  for (const key of Object.keys(defaultBlockComponents) as Array<
    keyof BlockComponents
  >) {
    const override = components[key];
    if (override !== undefined) Object.assign(c, { [key]: override });
  }
  return c;
}

/** Props of {@link ContentBody}. */
export interface ContentBodyProps {
  /** A post's or page's `body`. */
  blocks: readonly Block[];
  /**
   * Components that replace the defaults, per block type; a key set to
   * `undefined` keeps the default.
   */
  components?: Partial<BlockComponents>;
  /**
   * Called with the URL of a tapped link span, the media URL of a tapped
   * uploaded video, or a tapped YouTube or Vimeo URL. The app opens it (in
   * app, in a player or in the browser); `ContentBody` never opens a URL
   * itself. Without it, links render as plain styled text and videos as a
   * poster that does nothing.
   *
   * What it can receive:
   * - a link span: any `scheme:rest` URL except the schemes `javascript`,
   *   `data`, `vbscript`, `file`, `blob`, `about`, `intent`, `content`,
   *   `ws`, `wss`, `ftp` and `view-source` (any case). So `http`, `https`,
   *   `mailto`, `tel` and app schemes (your own and other apps') arrive:
   *   route your scheme in app and decide which others to open;
   * - an uploaded video: its `http` or `https` media URL;
   * - a video `url`: `https` on `youtube.com`, `www.youtube.com`,
   *   `m.youtube.com`, `youtu.be`, `vimeo.com`, `www.vimeo.com` or
   *   `player.vimeo.com` only.
   *
   * A URL that fails these checks renders as plain text (a link) or a
   * poster that is not pressable (a video), and never reaches `onLink`.
   */
  onLink?: (url: string) => void;
}

/**
 * Renders a content body (`Block[]`) with React Native components. Images
 * use `expo-image` when the app has it, otherwise the React Native `Image`.
 * Embeds render the component of their name in `components.embeds`, or
 * nothing; a block type this version does not know renders nothing.
 */
export function ContentBody({
  blocks,
  components,
  onLink,
}: ContentBodyProps): ReactElement {
  const c = withOverrides(components);
  return (
    <View>
      {blocks.map((block, i) => {
        if (block.type === 'embed') {
          // Own names only: `constructor` or `__proto__` is not an embed.
          const Embed = Object.prototype.hasOwnProperty.call(
            c.embeds,
            block.name,
          )
            ? c.embeds[block.name]
            : undefined;
          return Embed ? (
            <Embed
              key={i}
              name={block.name}
              props={block.props}
              onLink={onLink}
            />
          ) : null;
        }
        // A type from a newer server renders nothing.
        if (!COMPONENT_TYPES.has(block.type)) return null;
        const Component = c[block.type] as ComponentType<
          BlockProps<typeof block.type>
        >;
        return <Component key={i} block={block} onLink={onLink} />;
      })}
    </View>
  );
}

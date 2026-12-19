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

/** Props of {@link ContentBody}. */
export interface ContentBodyProps {
  /** A post's or page's `body`. */
  blocks: readonly Block[];
  /** Components that replace the defaults, per block type. */
  components?: Partial<BlockComponents>;
  /**
   * Called with the URL of a tapped link span, the media URL of a tapped
   * uploaded video, or a tapped YouTube or Vimeo URL. The app opens it (in
   * app, in a player or in the browser); `ContentBody` never opens a URL
   * itself. Without it, links render as plain styled text and videos as a
   * poster that does nothing.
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
  const c: BlockComponents = { ...defaultBlockComponents, ...components };
  return (
    <View>
      {blocks.map((block, i) => {
        if (block.type === 'embed') {
          const Embed = c.embeds[block.name];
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

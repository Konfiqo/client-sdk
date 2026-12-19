// @vitest-environment jsdom
import type { Block } from '@konfiqo/client/content';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentBody } from './ContentBody';
import type { BlockProps, EmbedProps } from './blocks';
import {
  contentImage,
  defaultBlockComponents,
  expoImageOf,
  isSafeLink,
  isSafeMediaUrl,
  isVideoLinkUrl,
} from './blocks';

afterEach(() => cleanup());

const media = (name: string, kind: 'image' | 'video' = 'image') => ({
  url: `https://gateway.test/v1/content/media/${name}`,
  kind,
});

/** The rendered body's top-level children (one per rendered block). */
const children = (container: HTMLElement) =>
  Array.from(container.firstElementChild?.children ?? []);

const style = (el: Element) =>
  JSON.parse(el.getAttribute('data-style') ?? '{}') as Record<string, unknown>;

describe('ContentBody', () => {
  it('renders every block type', () => {
    const Product = (props: EmbedProps) => (
      <span>product {String(props.props.sku)}</span>
    );
    const blocks: Block[] = [
      { type: 'heading', level: 2, spans: [{ text: 'Match report' }] },
      { type: 'heading', level: 3, spans: [{ text: 'First half' }] },
      {
        type: 'paragraph',
        spans: [{ text: 'A ' }, { text: 'big', bold: true }, { text: ' win' }],
      },
      {
        type: 'list',
        ordered: true,
        items: [[{ text: 'one' }], [{ text: 'two' }]],
      },
      { type: 'list', ordered: false, items: [[{ text: 'dot' }]] },
      { type: 'quote', spans: [{ text: 'We won.' }], source: 'The coach' },
      {
        type: 'image',
        media: media('pitch.jpg'),
        alt: 'The pitch',
        caption: 'Before kick-off',
      },
      { type: 'video', media: media('goal.mp4', 'video') },
      { type: 'divider' },
      { type: 'embed', name: 'commerce.product', props: { sku: 'S1' } },
    ];
    const { container } = render(
      <ContentBody
        blocks={blocks}
        components={{ embeds: { 'commerce.product': Product } }}
      />,
    );

    expect(children(container)).toHaveLength(blocks.length);
    expect(screen.getByRole('heading', { name: 'Match report' })).toBeDefined();
    expect(screen.getByRole('heading', { name: 'First half' })).toBeDefined();
    expect(screen.getByText('big').parentElement?.textContent).toBe(
      'A big win',
    );
    expect(style(screen.getByText('big'))).toMatchObject({
      fontWeight: '700',
    });
    expect(screen.getByText('1.')).toBeDefined();
    expect(screen.getByText('2.')).toBeDefined();
    expect(screen.getByText('two')).toBeDefined();
    expect(screen.getByText('•')).toBeDefined();
    expect(screen.getByText('We won.')).toBeDefined();
    expect(screen.getByText('The coach', { exact: false })).toBeDefined();
    const image = screen.getByRole('img', { name: 'The pitch' });
    expect(image.getAttribute('src')).toBe(media('pitch.jpg').url);
    expect(screen.getByText('Before kick-off')).toBeDefined();
    expect(screen.getByLabelText('Video')).toBeDefined();
    expect(screen.getByText('product S1')).toBeDefined();
  });

  it('link span calls onLink', () => {
    const onLink = vi.fn();
    render(
      <ContentBody
        blocks={[
          {
            type: 'paragraph',
            spans: [
              { text: 'Read the ' },
              { text: 'rules', link: 'https://example.test/rules' },
            ],
          },
        ]}
        onLink={onLink}
      />,
    );
    fireEvent.click(screen.getByRole('link', { name: 'rules' }));
    expect(onLink).toHaveBeenCalledWith('https://example.test/rules');
  });

  it('renders a link span as plain styled text without onLink', () => {
    render(
      <ContentBody
        blocks={[
          {
            type: 'paragraph',
            spans: [{ text: 'rules', link: 'https://example.test/rules' }],
          },
        ]}
      />,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(style(screen.getByText('rules'))).toMatchObject({
      textDecorationLine: 'underline',
    });
  });

  it('marks italic spans', () => {
    render(
      <ContentBody
        blocks={[{ type: 'paragraph', spans: [{ text: 'so', italic: true }] }]}
      />,
    );
    expect(style(screen.getByText('so'))).toMatchObject({
      fontStyle: 'italic',
    });
  });

  it('override replaces paragraph', () => {
    const Paragraph = ({ block }: BlockProps<'paragraph'>) => (
      <span data-testid="custom">
        {block.spans.map((s) => s.text).join('')}
      </span>
    );
    render(
      <ContentBody
        blocks={[
          { type: 'paragraph', spans: [{ text: 'Hello' }] },
          { type: 'heading', level: 2, spans: [{ text: 'Kept' }] },
        ]}
        components={{ paragraph: Paragraph }}
      />,
    );
    expect(screen.getByTestId('custom').textContent).toBe('Hello');
    expect(screen.getByRole('heading', { name: 'Kept' })).toBeDefined();
  });

  it('unknown embed renders nothing', () => {
    const { container } = render(
      <ContentBody
        blocks={[{ type: 'embed', name: 'commerce.unknown', props: {} }]}
        components={{ embeds: { 'commerce.product': () => <span>p</span> } }}
      />,
    );
    expect(children(container)).toHaveLength(0);
  });

  it.each(['constructor', 'toString', '__proto__'])(
    'an embed named %s renders nothing',
    (name) => {
      const { container } = render(
        <ContentBody
          blocks={[{ type: 'embed', name, props: {} }]}
          components={{ embeds: { 'commerce.product': () => <span>p</span> } }}
        />,
      );
      expect(children(container)).toHaveLength(0);
    },
  );

  it('a link span with a refused scheme is plain text', () => {
    const onLink = vi.fn();
    render(
      <ContentBody
        blocks={[
          {
            type: 'paragraph',
            spans: [{ text: 'bad', link: 'javascript:alert(1)' }],
          },
        ]}
        onLink={onLink}
      />,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(style(screen.getByText('bad'))).not.toHaveProperty(
      'textDecorationLine',
    );
    fireEvent.click(screen.getByText('bad'));
    expect(onLink).not.toHaveBeenCalled();
  });

  it('an override set to undefined keeps the default', () => {
    render(
      <ContentBody
        blocks={[
          { type: 'paragraph', spans: [{ text: 'Hello' }] },
          { type: 'embed', name: 'commerce.product', props: {} },
        ]}
        components={{ paragraph: undefined, embeds: undefined }}
      />,
    );
    expect(screen.getByText('Hello')).toBeDefined();
  });

  it('defaultBlockComponents can be wrapped by an override', () => {
    const Default = defaultBlockComponents.paragraph;
    render(
      <ContentBody
        blocks={[{ type: 'paragraph', spans: [{ text: 'Wrapped' }] }]}
        components={{
          paragraph: (props) => (
            <section data-testid="wrap">
              <Default {...props} />
            </section>
          ),
        }}
      />,
    );
    expect(screen.getByTestId('wrap').textContent).toBe('Wrapped');
  });

  it.each(['javascript:alert(1)', 'data:image/png;base64,AA', 'myapp://x.png'])(
    'an image whose media url is %j renders nothing',
    (url) => {
      const { container } = render(
        <ContentBody
          blocks={[{ type: 'image', media: { url, kind: 'image' }, alt: 'x' }]}
        />,
      );
      expect(children(container)).toHaveLength(0);
    },
  );

  it.each([
    { url: 'myapp://video/1' },
    { url: 'https://example.test/video.mp4' },
    { url: 'https://youtube.com.evil.example/watch?v=x' },
    { media: { url: 'javascript:alert(1)', kind: 'video' as const } },
  ])('a video with a refused url is a poster that is not a button: %j', (v) => {
    const onLink = vi.fn();
    render(<ContentBody blocks={[{ type: 'video', ...v }]} onLink={onLink} />);
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByLabelText('Video'));
    expect(onLink).not.toHaveBeenCalled();
  });

  it('a link span with an allowed scheme calls onLink', () => {
    const onLink = vi.fn();
    render(
      <ContentBody
        blocks={[
          {
            type: 'paragraph',
            spans: [
              { text: 'mail', link: 'mailto:info@example.test' },
              { text: 'app', link: 'myapp://news/x' },
            ],
          },
        ]}
        onLink={onLink}
      />,
    );
    fireEvent.click(screen.getByRole('link', { name: 'mail' }));
    fireEvent.click(screen.getByRole('link', { name: 'app' }));
    expect(onLink.mock.calls).toEqual([
      ['mailto:info@example.test'],
      ['myapp://news/x'],
    ]);
  });

  it('skips a block type it does not know', () => {
    const { container } = render(
      <ContentBody
        blocks={
          [
            { type: 'gallery' },
            { type: 'embeds' },
            { type: 'toString' },
          ] as unknown as Block[]
        }
      />,
    );
    expect(children(container)).toHaveLength(0);
  });

  it('an uploaded video poster calls onLink with the media url', () => {
    const onLink = vi.fn();
    render(
      <ContentBody
        blocks={[{ type: 'video', media: media('goal.mp4', 'video') }]}
        onLink={onLink}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Video' }));
    expect(onLink).toHaveBeenCalledWith(media('goal.mp4', 'video').url);
  });

  it('a YouTube or Vimeo video calls onLink with its url', () => {
    const onLink = vi.fn();
    const url = 'https://www.youtube.com/watch?v=abc';
    render(<ContentBody blocks={[{ type: 'video', url }]} onLink={onLink} />);
    fireEvent.click(screen.getByRole('button', { name: 'Video' }));
    expect(onLink).toHaveBeenCalledWith(url);
  });

  it('a video poster is not a button without onLink', () => {
    render(
      <ContentBody blocks={[{ type: 'video', url: 'https://vimeo.com/1' }]} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Video')).toBeDefined();
  });

  it('a video with neither media nor url renders nothing', () => {
    const { container } = render(<ContentBody blocks={[{ type: 'video' }]} />);
    expect(children(container)).toHaveLength(0);
  });

  it('uses the React Native Image when expo-image is absent', () => {
    render(
      <ContentBody
        blocks={[{ type: 'image', media: media('a.png'), alt: 'A' }]}
      />,
    );
    expect(
      screen.getByRole('img', { name: 'A' }).getAttribute('data-component'),
    ).toBe('react-native-image');
  });
});

describe('expo-image', () => {
  it('expoImageOf takes the Image export of the module, else null', () => {
    const Image = () => null;
    expect(expoImageOf({ Image })).toBe(Image);
    expect(expoImageOf(null)).toBeNull();
    expect(expoImageOf({})).toBeNull();
  });

  it('contentImage renders expo-image with the url, alt and contentFit', () => {
    const Expo = vi.fn(
      (props: {
        source: { uri: string };
        accessibilityLabel?: string;
        contentFit?: string;
      }) => (
        <img
          alt={props.accessibilityLabel}
          src={props.source.uri}
          data-fit={props.contentFit}
        />
      ),
    );
    const Image = contentImage(Expo);
    render(<Image uri={media('b.webp').url} alt="B" />);
    const img = screen.getByRole('img', { name: 'B' });
    expect(img.getAttribute('src')).toBe(media('b.webp').url);
    expect(img.getAttribute('data-fit')).toBe('contain');
  });
});

describe('link schemes', () => {
  it.each([
    'javascript:alert(1)',
    '  JavaScript:alert(1)',
    'intent://scan/#Intent;scheme=x;end',
    'data:text/html;base64,PHA+',
    'vbscript:x',
    'file:///etc/passwd',
    'blob:https://a.test/1',
    'about:blank',
    'content://x',
    'ws://a.test',
    'wss://a.test',
    'ftp://a.test',
    'view-source:https://a.test',
    '/relative/path',
    'no-scheme',
    'https:',
    '',
  ])('refuses %j', (url) => {
    expect(isSafeLink(url)).toBe(false);
  });

  it.each([
    'https://example.test/a',
    'http://example.test/a',
    'mailto:info@example.test',
    'tel:+900000000000',
    'myapp://news/season-opener',
  ])('allows %j', (url) => {
    expect(isSafeLink(url)).toBe(true);
  });

  it('an uploaded video media url is http or https only', () => {
    expect(isSafeMediaUrl('https://gateway.test/v1/content/media/a.mp4')).toBe(
      true,
    );
    expect(isSafeMediaUrl(' HTTP://a.test/v.mp4')).toBe(true);
    expect(isSafeMediaUrl('myapp://video/1')).toBe(false);
    expect(isSafeMediaUrl('javascript:alert(1)')).toBe(false);
  });

  it.each([
    'https://www.youtube.com/watch?v=x',
    'https://youtu.be/x',
    'https://m.youtube.com/watch?v=x',
    'https://vimeo.com/123',
    'https://player.vimeo.com/video/1',
    'https://WWW.YouTube.com/watch?v=x',
  ])('allows the video url %j', (url) => {
    expect(isVideoLinkUrl(url)).toBe(true);
  });

  it.each([
    'https://example.test/video.mp4',
    'https://youtube.com.evil.example/x',
    'https://vimeo.com.evil.com/1',
    'https://evilvimeo.com/1',
    'https://vimeo.com@evil.com/1',
    'https://evil.com/vimeo.com',
    'http://vimeo.com/1',
    'https://vimeo.com/\n1',
    ' https://vimeo.com/1',
    'javascript:alert(1)',
    'myapp://video/1',
  ])('refuses the video url %j', (url) => {
    expect(isVideoLinkUrl(url)).toBe(false);
  });
});

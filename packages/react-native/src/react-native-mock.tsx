// Test double for `react-native` (aliased in vitest.config.ts): the few host
// components `./content` uses, rendered as DOM elements so the tests can use
// Testing Library under jsdom. `accessibilityRole` and `accessibilityLabel`
// become `role` and `aria-label`, `onPress` a click, and the flattened style
// is in `data-style`. Not part of the build.
import type { ReactNode } from 'react';

type Style = Record<string, unknown> | undefined | false | null;
type StyleProp = Style | StyleProp[];

interface HostProps {
  children?: ReactNode;
  style?: StyleProp;
  accessibilityRole?: string;
  accessibilityLabel?: string;
  testID?: string;
  onPress?: () => void;
}

const ROLES: Record<string, string> = { header: 'heading', image: 'img' };

function flatten(style: StyleProp): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return style ? style : {};
}

function hostProps(props: HostProps) {
  const role = props.accessibilityRole;
  return {
    role: role ? (ROLES[role] ?? role) : undefined,
    'aria-label': props.accessibilityLabel,
    'data-testid': props.testID,
    'data-style': JSON.stringify(flatten(props.style)),
    onClick: props.onPress,
  };
}

export function View(props: HostProps) {
  return <div {...hostProps(props)}>{props.children}</div>;
}

export function Text(props: HostProps) {
  return <span {...hostProps(props)}>{props.children}</span>;
}

export function Pressable(props: HostProps) {
  return <div {...hostProps(props)}>{props.children}</div>;
}

export function Image(
  props: HostProps & { source: { uri: string }; resizeMode?: string },
) {
  return (
    <img
      {...hostProps(props)}
      src={props.source.uri}
      data-component="react-native-image"
      data-resize-mode={props.resizeMode}
    />
  );
}

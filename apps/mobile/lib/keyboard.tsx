import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Dimensions, Keyboard, LayoutAnimation, Platform, ScrollView, TextInput, View, type BlurEvent, type FocusEvent, type KeyboardEvent, type KeyboardMetrics, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { covered, scrollFor } from "./keyboard-logic";

const ios = Platform.OS === "ios";
/** React Native for the web knows this by its older name only. */
type Focused = typeof TextInput.State.currentlyFocusedInput;
const focused = () => {
  const state = TextInput.State as { currentlyFocusedInput?: Focused; currentlyFocusedField?: Focused };
  return state.currentlyFocusedInput ? state.currentlyFocusedInput() : state.currentlyFocusedField?.();
};

/** Where the keyboard is now, or null while it is closed. A sheet can open with the keyboard already up, so it starts from the present state. */
function useKeyboard(): KeyboardMetrics | null {
  const [at, setAt] = useState<KeyboardMetrics | null>(() => (Platform.OS !== "web" && Keyboard.isVisible() ? Keyboard.metrics() ?? null : null));
  useEffect(() => {
    const move = (e: KeyboardEvent, to: KeyboardMetrics | null) => {
      if (ios && e.duration > 10) LayoutAnimation.configureNext({ duration: e.duration, update: { duration: e.duration, type: LayoutAnimation.Types.keyboard } });
      setAt(to);
    };
    const subs = [
      Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) => move(e, e.endCoordinates)),
      Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", (e) => move(e, null)),
    ];
    return () => subs.forEach((x) => x.remove());
  }, []);
  return at;
}
export const useKeyboardUp = () => useKeyboard() !== null;

/** Keeps what is in it above the keyboard. Use it to fill a screen or a Modal: neither gets smaller on its own when the keyboard opens. */
export function Lift({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const keyboard = useKeyboard(), [end, setEnd] = useState(0);
  const pad = covered(end, keyboard && { top: keyboard.screenY, height: keyboard.height }, Dimensions.get("window").height);
  return (
    <View onLayout={(e) => setEnd(e.nativeEvent.layout.y + e.nativeEvent.layout.height)} onFocus={(e) => e.stopPropagation()} onBlur={(e) => e.stopPropagation()}
      style={[{ flex: 1 }, style, { paddingBottom: pad }]}>{children}</View>
  );
}

/**
 * Scrolls the field being typed in into sight, also when the keyboard makes the space smaller.
 * Spread `scroll` on the ScrollView and `content` on the one View inside it.
 */
export function useFieldInView() {
  const body = useRef<ComponentRef<typeof ScrollView>>(null), inner = useRef<ComponentRef<typeof View>>(null);
  const at = useRef({ offset: 0, view: 0, typing: false });
  const show = () => {
    const field = focused();
    if (!at.current.typing || !field || !inner.current) return;
    field.measureLayout(inner.current, (_x, y, _w, height) => {
      const to = scrollFor({ y, height }, at.current.offset, at.current.view);
      if (to !== null) body.current?.scrollTo({ y: to, animated: true });
    });
  };
  return {
    body, inner,
    scroll: {
      ref: body, scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => { at.current.offset = e.nativeEvent.contentOffset.y; },
      onLayout: (e: LayoutChangeEvent) => { const h = e.nativeEvent.layout.height, less = h < at.current.view; at.current.view = h; if (less) show(); },
    },
    // The event stops here, so a sheet does not also scroll the screen it was opened from.
    content: {
      ref: inner, collapsable: false,
      onFocus: (e: FocusEvent) => { e.stopPropagation(); at.current.typing = true; show(); },
      onBlur: (e: BlurEvent) => { e.stopPropagation(); at.current.typing = false; },
    },
  };
}

import { mSource, type M } from "gt-react-native";

export type MessageResolver = M;

// Fork code outside React; gt-react-native no longer exposes a synchronous current-locale resolver.
export const m: M = mSource;

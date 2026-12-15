import { mSource, type M, type Msg } from "gt-react";

export type MessageResolver = M;

// Fork code outside React; gt-react no longer exposes a synchronous current-locale resolver.
export const m: M = mSource;

/** `T` as a constant table holds it: its `label` is still a `msg()` message for `m()` to resolve. */
export type Unresolved<T> = T extends unknown
  ? Omit<T, "label"> & { readonly label: string | Msg }
  : never;

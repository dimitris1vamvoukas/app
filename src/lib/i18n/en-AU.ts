/**
 * Every user-facing string lives here (English, Australia). To translate, copy this file and swap the import
 * in `src/lib/i18n/index.ts`. Placeholders use {name} and are filled with `fill()`.
 */
export const strings = {
  app: {
    name: "MoveQuote",
    tagline: "Photo-based moving quotes for Australian removalists",
  },
  common: {
    save: "Save",
    saved: "Saved",
    cancel: "Cancel",
    back: "Back",
    next: "Next",
    continue: "Continue",
    loading: "Loading…",
    error: "Something went wrong. Please try again.",
    delete: "Delete",
    add: "Add",
    edit: "Edit",
    close: "Close",
    yes: "Yes",
    no: "No",
    optional: "optional",
    search: "Search",
  },
} as const;

export type Strings = typeof strings;

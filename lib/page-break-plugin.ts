import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/**
 * Space before a block that starts a new sheet.
 *
 * The gap cannot be written as a plain inline style: ProseMirror owns its DOM
 * and drops unknown attributes when it re-renders a node. A node decoration is
 * applied by ProseMirror itself, so the padding survives typing and undo.
 */

export interface PageBreak {
  pos: number;
  pad: number;
}

export const PAGE_BREAK_META = "pageBreaks";

export const pageBreakKey = new PluginKey<DecorationSet>("pageBreakSpacing");

export const PageBreakSpacing = Extension.create({
  name: "pageBreakSpacing",

  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: pageBreakKey,
        state: {
          init: () => DecorationSet.empty,
          apply(transaction, previous) {
            const breaks = transaction.getMeta(PAGE_BREAK_META) as
              | PageBreak[]
              | undefined;

            if (!breaks) {
              return previous.map(transaction.mapping, transaction.doc);
            }

            return DecorationSet.create(
              transaction.doc,
              breaks.flatMap(({ pos, pad }) => {
                const node = transaction.doc.nodeAt(pos);

                if (!node) {
                  return [];
                }

                return [
                  Decoration.node(pos, pos + node.nodeSize, {
                    style: `padding-top: ${pad}px`,
                  }),
                ];
              }),
            );
          },
        },
        props: {
          decorations(state) {
            return pageBreakKey.getState(state) ?? null;
          },
        },
      }),
    ];
  },
});

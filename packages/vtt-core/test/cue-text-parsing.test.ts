import { describe, expect, it } from "vitest";
import WebVTTParseCueText, {
    WebVTTBold,
    WebVTTClass,
    WebVTTInternalNode,
    WebVTTItalic,
    WebVTTLanguage,
    WebVTTNodeList,
    WebVTTRuby,
    WebVTTRubyText,
    WebVTTText,
    WebVTTUnderline,
    WebVTTVoice,
} from "../src/VTTCueTextParser";
import VTTParser from "../src/VTTParser";
import VTTCue from "../src/VTTCue";

// Serialize the parsed node tree into a compact, deterministic structure.
function serialize(node: unknown): unknown {
    if (node instanceof WebVTTText) {
        return { type: "text", value: node.value };
    }
    if (node instanceof WebVTTInternalNode) {
        const type =
            node instanceof WebVTTVoice ? "voice"
            : node instanceof WebVTTLanguage ? "lang"
            : node instanceof WebVTTRubyText ? "rt"
            : node instanceof WebVTTRuby ? "ruby"
            : node instanceof WebVTTBold ? "b"
            : node instanceof WebVTTItalic ? "i"
            : node instanceof WebVTTUnderline ? "u"
            : node instanceof WebVTTClass ? "c"
            : node instanceof WebVTTNodeList ? "root"
            : "internal";
        const out: Record<string, unknown> = { type, children: node.children.map(serialize) };
        if (node.classNames.length > 0) out.classes = node.classNames;
        if (node.lang) out.lang = node.lang;
        if (node instanceof WebVTTVoice) out.voice = node.value;
        return out;
    }
    return { type: "unknown" };
}

function parse(input: string, language?: string) {
    return serialize(WebVTTParseCueText(input, language)) as Record<string, unknown>;
}

// Collect every text value in document order.
function visibleText(node: unknown): string {
    if (node instanceof WebVTTText) return node.value;
    if (node instanceof WebVTTInternalNode) return node.children.map(visibleText).join("");
    return "";
}

describe("WebVTT cue text parsing - visible text preservation", () => {
    it("keeps all text inside a voice tag with its annotation", () => {
        const tree = parse("<v Bob>Hello there</v>") as any;
        const voice = tree.children[0];
        expect(voice.type).toBe("voice");
        expect(voice.voice).toBe("Bob");
        expect(voice.children).toEqual([{ type: "text", value: "Hello there" }]);
    });

    it("keeps nested voice, language and class markup together", () => {
        const tree = parse("<v Bob><lang ja><c.hero>こんにちは</c></lang></v>") as any;
        const voice = tree.children[0];
        expect(voice.type).toBe("voice");
        expect(voice.voice).toBe("Bob");
        const lang = voice.children[0];
        expect(lang.type).toBe("lang");
        expect(lang.lang).toBe("ja");
        const cls = lang.children[0];
        expect(cls.type).toBe("c");
        expect(cls.classes).toEqual(["hero"]);
        expect(cls.children).toEqual([{ type: "text", value: "こんにちは" }]);
    });

    it("renders bold/italic/underline nested inside voice", () => {
        const root = WebVTTParseCueText("<v Bob><b>big</b> <i>slant</i> <u>line</u></v>");
        expect(visibleText(root)).toBe("big slant line");
        const voice = root.children[0];
        expect(voice).toBeInstanceOf(WebVTTVoice);
        expect(voice!.children.map(c => c.constructor.name)).toEqual([
            "WebVTTBold", "WebVTTText", "WebVTTItalic", "WebVTTText", "WebVTTUnderline",
        ]);
    });

    it("preserves ruby base and ruby text pairs", () => {
        const tree = parse("<ruby>漢字<rt>かんじ</rt></ruby>") as any;
        const ruby = tree.children[0];
        expect(ruby.type).toBe("ruby");
        expect(ruby.children).toEqual([
            { type: "text", value: "漢字" },
            { type: "rt", children: [{ type: "text", value: "かんじ" }] },
        ]);
    });

    it("closes the whole ruby when </ruby> is seen while inside an <rt>", () => {
        const tree = parse("<ruby>base<rt>gloss</ruby> after") as any;
        const ruby = tree.children[0];
        expect(ruby.type).toBe("ruby");
        expect(ruby.children).toEqual([
            { type: "text", value: "base" },
            { type: "rt", children: [{ type: "text", value: "gloss" }] },
        ]);
        // Text after the recovered ruby must be a sibling at the root, not nested in it.
        expect(tree.children[1]).toEqual({ type: "text", value: " after" });
    });

    it("pops the language stack for language nodes closed implicitly by misordered tags", () => {
        const tree = parse('<lang ja><b>bold</lang> plain') as any;
        const lang = tree.children[0];
        expect(lang.type).toBe("lang");
        const afterClass = WebVTTParseCueText('<lang ja><b>bold</lang><c.x>x</c>').children[1] as WebVTTClass;
        expect(afterClass.lang).toBe("");
    });

    it("does not crash on unclosed tags and keeps following text", () => {
        const root = WebVTTParseCueText("<v Bob>still here <b>bold tail");
        expect(visibleText(root)).toBe("still here bold tail");
    });

    it("does not crash on misordered closing tags", () => {
        const root = WebVTTParseCueText("<b>bold <i>both</b> italic</i> end");
        expect(visibleText(root)).toBe("bold both italic end");
    });

    it("ignores unknown tags but keeps their text", () => {
        const root = WebVTTParseCueText("before <xyz>ignored tag</xyz> after");
        expect(visibleText(root)).toBe("before ignored tag after");
        const root2 = WebVTTParseCueText("<foo.bar baz>text</foo>");
        expect(visibleText(root2)).toBe("text");
    });

    it("handles empty annotations without dropping text", () => {
        const root = WebVTTParseCueText("<v>anonymous line</v>");
        expect(visibleText(root)).toBe("anonymous line");
        const voice = root.children[0];
        expect(voice).toBeInstanceOf(WebVTTVoice);
        expect((voice as WebVTTVoice).value).toBe("");
    });

    it("restores escaped characters in text and annotations", () => {
        const tree = parse("<v Tom &amp; Jerry>salt &amp; pepper &#64; home &lt;3</v>") as any;
        const voice = tree.children[0];
        expect(voice.voice).toBe("Tom & Jerry");
        expect(voice.children[0].value).toBe("salt & pepper @ home <3");
    });

    it("excludes empty class names from the class list", () => {
        const root = WebVTTParseCueText("<c.a..b>x</c>").children[0] as WebVTTClass;
        expect(root.classNames).toEqual(["a", "b"]);
        const root2 = WebVTTParseCueText("<c.>x</c>").children[0] as WebVTTClass;
        expect(root2.classNames).toEqual([]);
    });
});

describe("WebVTT cue text parsing - language stack handling", () => {
    it("applies the track fallback language when no lang tag is present", () => {
        const root = WebVTTParseCueText("plain", "fr") as any;
        expect(root.lang).toBe("fr");
        const cls = WebVTTParseCueText("<c.x>plain</c>", "fr").children[0] as WebVTTClass;
        expect(cls.lang).toBe("fr");
    });

    it("restores language state after a lang tag closes", () => {
        const tree = parse('<lang ja>日本語</lang> english') as any;
        expect(tree.children).toMatchObject([
            { type: "lang", lang: "ja", children: [{ type: "text", value: "日本語" }] },
            { type: "text", value: " english" },
        ]);
        // A new tag after </lang> must not inherit the popped language.
        const cls = WebVTTParseCueText('<lang ja>日本語</lang><c.x>x</c>').children[1] as WebVTTClass;
        expect(cls.lang).toBe("");
    });

    it("balances the language stack even when lang tags are unclosed/misordered", () => {
        // Two independent parses must not influence each other's language state.
        const first = WebVTTParseCueText('<lang ja>unclosed') as WebVTTNodeList;
        const second = WebVTTParseCueText('<c.x>x</c>') as WebVTTNodeList;
        expect((second.children[0] as WebVTTClass).lang).toBe("");
        expect(visibleText(first)).toBe("unclosed");
    });
});

describe("WebVTT cue text parsing - determinism and isolation", () => {
    it("produces identical trees when parsing the same input repeatedly", () => {
        const input = "<v Bob><lang ja><c.a>Hi <b>there</b></c></lang></lang></v> plain <ruby>字<rt>じ</rt></ruby>";
        const runs = Array.from({ length: 5 }, () => JSON.stringify(parse(input)));
        expect(new Set(runs).size).toBe(1);
    });

    it("keeps adjacent cues independent inside a full file parse", () => {
        const file = [
            "WEBVTT",
            "",
            "00:00:01.000 --> 00:00:02.000",
            "<v Alice>first line",
            "",
            "00:00:03.000 --> 00:00:04.000",
            "<v Bob>second line</v>",
            "",
            "00:00:05.000 --> 00:00:06.000",
            "<lang ja><b>broken unclosed third",
            "",
            "00:00:07.000 --> 00:00:08.000",
            "<c.fresh>fourth line</c>",
        ].join("\n");
        const parser = new VTTParser(file);
        expect(parser.cues).toHaveLength(4);
        const [cue1, cue2, cue3, cue4] = parser.cues as VTTCue[];
        expect(cue1.startTime).toBe(1);
        expect(cue1.endTime).toBe(2);
        expect(cue2.startTime).toBe(3);
        expect(cue2.endTime).toBe(4);
        expect(cue3.startTime).toBe(5);
        expect(cue3.endTime).toBe(6);
        expect(cue4.startTime).toBe(7);
        expect(cue4.endTime).toBe(8);
        const tree1 = WebVTTParseCueText(cue1.text);
        const tree2 = WebVTTParseCueText(cue2.text);
        const tree3 = WebVTTParseCueText(cue3.text);
        const tree4 = WebVTTParseCueText(cue4.text);
        expect(visibleText(tree1)).toBe("first line");
        expect(visibleText(tree2)).toBe("second line");
        expect(visibleText(tree3)).toBe("broken unclosed third");
        expect(visibleText(tree4)).toBe("fourth line");
        expect(tree1.children[0]).toBeInstanceOf(WebVTTVoice);
        expect(tree2.children[0]).toBeInstanceOf(WebVTTVoice);
        // The malformed third cue must not leak its open language into the fourth.
        expect((tree4.children[0] as WebVTTClass).lang).toBe("");
    });

    it("never loops or grows state on pathological malformed input", () => {
        const inputs = [
            "<".repeat(1000),
            "<".repeat(1000) + ">".repeat(1000),
            "<v".repeat(500),
            "</".repeat(500),
            "&".repeat(1000),
            "<lang ja>".repeat(200) + "text",
        ];
        for (const input of inputs) {
            const start = Date.now();
            const root = WebVTTParseCueText(input);
            expect(Date.now() - start).toBeLessThan(1000);
            expect(root).toBeInstanceOf(WebVTTNodeList);
        }
    });

    it("parses many heavily-marked cues quickly and stays stable across runs", () => {
        const cueText = [
            '<v Speaker One &amp; Co><lang ja><c.red>赤い</c></lang>',
            "<b>bold</b> <i>italic</i> <u>under</u>",
            "<ruby>漢字<rt>かんじ</rt></ruby>",
            "<c.a.b>escaped &lt;tag&gt; &amp; ampersand</c>",
        ].join(" ");
        const count = 2000;
        const fileLines = ["WEBVTT", ""];
        for (let i = 0; i < count; i++) {
            const t = i + 1;
            fileLines.push(
                `00:00:${String(t % 60).padStart(2, "0")}.000 --> 00:00:${String((t + 1) % 60).padStart(2, "0")}.000`,
                cueText,
                "",
            );
        }
        const parser = new VTTParser(fileLines.join("\n"));
        expect(parser.cues).toHaveLength(count);

        const countNodes = (node: unknown): number =>
            node instanceof WebVTTInternalNode
                ? 1 + node.children.reduce((sum, child) => sum + countNodes(child), 0)
                : 1;

        const start = Date.now();
        let baseline = 0;
        for (let run = 0; run < 5; run++) {
            let totalNodes = 0;
            for (const cue of parser.cues) {
                totalNodes += countNodes(WebVTTParseCueText((cue as VTTCue).text));
            }
            // Every run must produce exactly the same node count: no retained
            // nodes or language state from the previous parse.
            if (run === 0) baseline = totalNodes;
            else expect(totalNodes).toBe(baseline);
        }
        const elapsed = Date.now() - start;
        // 10k parses of richly marked cues must stay well within a tight budget.
        expect(elapsed).toBeLessThan(2000);
    });
});

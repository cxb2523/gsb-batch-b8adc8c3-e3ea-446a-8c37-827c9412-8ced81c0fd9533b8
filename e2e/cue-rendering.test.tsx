import { expect, test } from "vitest";
import { VTTCue, WebVTTParseCueText, WebVTTText, WebVTTInternalNode } from "@react-av/vtt-core";

// Browser tests execute inside the page, so the DOM is directly available.
// Build the cue DOM through the real WebVTT parser + getCueAsHTML path.
function renderCueText(text: string) {
    document.getElementById("cue-host")?.remove();
    const cue = new VTTCue(0, 1, text);
    const markup = cue.getCueAsHTML();
    const host = document.createElement("div");
    host.id = "cue-host";
    host.append(markup);
    document.body.append(host);
    return host;
}

function visibleText(node: unknown): string {
    if (node instanceof WebVTTText) return node.value;
    if (node instanceof WebVTTInternalNode) return node.children.map(visibleText).join("");
    return "";
}

test("voice annotation becomes a titled inline element that keeps its text", () => {
    const host = renderCueText("<v Bob>Hello there</v>");
    const voice = host.querySelector("span[title]")!;
    expect(voice).toBeTruthy();
    expect(voice.getAttribute("title")).toBe("Bob");
    expect(voice.textContent).toBe("Hello there");
    // <v> is not valid HTML; it must never be emitted as a custom element.
    expect(host.querySelector("v")).toBeNull();
});

test("language tags set the element lang attribute and nested markup survives", () => {
    const host = renderCueText('<v Bob><lang ja><c.hero>こんにちは</c></lang></v>');
    const lang = host.querySelector("span[lang='ja']")!;
    expect(lang).toBeTruthy();
    const cls = host.querySelector("span.hero")!;
    expect(cls).toBeTruthy();
    expect(cls.textContent).toBe("こんにちは");
    expect(host.textContent).toBe("こんにちは");
});

test("bold, italic and underline map to their semantic elements", () => {
    const host = renderCueText("<b>big</b> <i>slant</i> <u>line</u>");
    expect(host.querySelector("b")?.textContent).toBe("big");
    expect(host.querySelector("i")?.textContent).toBe("slant");
    expect(host.querySelector("u")?.textContent).toBe("line");
});

test("ruby bases and ruby text are rendered as matched ruby/rt pairs", () => {
    const host = renderCueText("<ruby>漢字<rt>かんじ</rt></ruby>");
    const ruby = host.querySelector("ruby")!;
    expect(ruby).toBeTruthy();
    const rt = ruby.querySelector("rt")!;
    expect(rt).toBeTruthy();
    expect(rt.textContent).toBe("かんじ");
    expect(ruby.textContent).toContain("漢字");
});

test("class names are applied to the rendered element", () => {
    const host = renderCueText('<c.red.big>colored</c>');
    const span = host.querySelector("span.red.big")!;
    expect(span).toBeTruthy();
    expect(span.textContent).toBe("colored");
});

test("malformed tags never crash and never drop the remaining text", () => {
    const host = renderCueText("<v Bob>still here <b>bold tail");
    expect(host.textContent).toBe("still here bold tail");

    const host2 = renderCueText("<b>bold <i>both</b> italic</i> end");
    expect(host2.textContent).toBe("bold both italic end");

    const host3 = renderCueText("before <xyz>ignored</xyz> after");
    expect(host3.textContent).toBe("before ignored after");
});

test("escaped characters in text and voice annotations are decoded", () => {
    const host = renderCueText("<v Tom &amp; Jerry>salt &amp; pepper &#64; home</v>");
    const voice = host.querySelector("span[title]")!;
    expect(voice.getAttribute("title")).toBe("Tom & Jerry");
    expect(voice.textContent).toBe("salt & pepper @ home");
});

test("repeated parses are independent and do not leak language state", () => {
    const first = WebVTTParseCueText('<lang ja>unclosed');
    const second = WebVTTParseCueText('<c.x>x</c>') as any;
    expect(visibleText(first)).toBe("unclosed");
    expect(second.children[0].lang).toBe("");
});

test("inline timestamps render as inert hidden markers, not processing instructions", () => {
    const host = renderCueText("<00:00:01.000>spoken word");
    // Processing instructions cannot appear inside an HTML element; the marker
    // must be a real element that keeps the spoken text visible.
    expect(host.textContent).toBe("spoken word");
    const marker = host.querySelector("[data-timestamp]")!;
    expect(marker).toBeTruthy();
    expect(marker.getAttribute("data-timestamp")).toBe("00:00:01.000");
    expect(marker.hidden).toBe(true);
});

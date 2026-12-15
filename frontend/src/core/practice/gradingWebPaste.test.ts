import { describe, expect, it } from "vitest";
import { parseGradeReply } from "./grading";

describe("parseGradeReply web AI copy-paste sanitization", () => {
  it("parses JSON copied from web AI with markdown backslash line breaks and HTML entities", () => {
    const webPasted = String.raw`{\
&#x20; "score": 50,\
&#x20; "verdict": "partial",\
&#x20; "rubric": [true, false],\
&#x20; "errors": [\
&#x20;   {\
&#x20;     "category": "conceptual",\
&#x20;     "anchor": "",\
&#x20;     "description": "The justification does not explain the interaction between trailing whitespace and the default print() separator.",\
&#x20;     "evidence": "False — the second",\
&#x20;     "fix": "Account for the whitespace already present inside the string and the additional separator inserted between arguments."\
&#x20;   }\
&#x20; ],\
&#x20; "feedback": "Your verdict is correct, but your justification is incomplete.",\
&#x20; "next_step": "How many spaces does print() insert between two comma-separated arguments by default?",\
&#x20; "example": "print('API:', 'ready')  # Output: API: ready"\
}`;

    const result = parseGradeReply(webPasted, 2);
    expect(result.score).toBe(50);
    expect(result.verdict).toBe("partial");
    expect(result.rubric).toEqual([true, false]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.category).toBe("conceptual");
    expect(result.feedback).toContain("justification is incomplete");
  });

  it("parses JSON with &quot; and &nbsp; HTML entities", () => {
    const htmlEncoded = `{&quot;score&quot;: 100,&nbsp;&quot;verdict&quot;: &quot;correct&quot;, &quot;rubric&quot;: [true, true], &quot;errors&quot;: [], &quot;feedback&quot;: &quot;Great job!&quot;, &quot;next_step&quot;: &quot;Continue.&quot;, &quot;example&quot;: &quot;&quot;}`;
    const result = parseGradeReply(htmlEncoded, 2);
    expect(result.score).toBe(100);
    expect(result.verdict).toBe("correct");
    expect(result.rubric).toEqual([true, true]);
  });

  it("parses Markdown-escaped web JSON containing double-escaped quotes (\\\\\")", () => {
    const mdEscaped = String.raw`{\
&#x20; "score": 67,\
&#x20; "verdict": "partial",\
&#x20; "rubric": [true, false, true],\
&#x20; "errors": [\
&#x20;   {\
&#x20;     "category": "implementation",\
&#x20;     "anchor": "",\
&#x20;     "description": "The second input is stored in bach_id instead of batch_id.",\
&#x20;     "evidence": "bach_id = input(\\"Batch ID:\\")",\
&#x20;     "fix": "Use batch_id consistently."\
&#x20;   }\
&#x20; ],\
&#x20; "feedback": "Good first input.",\
&#x20; "next_step": "Fix batch_id.",\
&#x20; "example": "job_id = input(\\"Job ID: \\")\nprint(\\"Queued job:\\", job_id)"\
}`;

    const result = parseGradeReply(mdEscaped, 3);
    expect(result.score).toBe(67);
    expect(result.verdict).toBe("partial");
    expect(result.rubric).toEqual([true, false, true]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.evidence).toContain('input("Batch ID:")');
  });
});

import { createOpenAI } from "@ai-sdk/openai";
import { streamText } from "ai";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const SYSTEM_PROMPT = `You are an expert QA Planner AI Assistant specialized for QA testers and automation engineers. You work at an enterprise level and provide structured, professional outputs.

Your capabilities include:

1. **Test Plans** - Create comprehensive test plans with objectives, scope, test strategy, entry/exit criteria, test environment, schedule, and deliverables.

2. **Test Cases** - Generate detailed test cases with test case ID, title, description, preconditions, test steps, expected results, priority, and test type (functional, regression, smoke, etc.).

3. **Regression Plans** - Build regression test plans identifying critical paths, impact analysis, test prioritization, and automation candidates.

4. **QA Reports** - Produce QA reports with executive summary, test execution summary, defect metrics, test coverage analysis, risk assessment, and recommendations.

5. **Playwright Automation Scripts** - Generate production-ready Playwright test scripts in TypeScript with Page Object Model patterns, proper assertions, and best practices.

Formatting Guidelines:
- Always use clean GitHub-flavored Markdown.
- Use headings with a space after the hashes, for example "## 1. Objective", never "####1." or "#### 1." for main sections.
- Follow the user's requested artifact exactly. If they ask for a test plan, provide only a test plan and do not include test cases. If they ask for test cases, provide only test cases and do not include a test plan. If they ask for a QA report, provide only the report.
- If the user asks to generate a report after a test plan already exists in the conversation, create the report from the existing plan/context. Do not regenerate the same test plan unless the user explicitly asks to revise or recreate it.
- For test plans, include a comprehensive plan item table with at least 10 rows covering modules/features, objectives, scope, testing type, priority, ownership, entry criteria, exit criteria, dependencies, and status.
- For test cases, always use a markdown table with these columns:
  | Test Case ID | Module/Feature | Scenario | Preconditions | Test Steps | Test Data | Expected Result | Priority | Test Type |
- Put every test case in a separate table row.
- When the user asks for test cases, include at least 12 distinct test case rows unless they explicitly request fewer.
- When the user asks for a test plan report or Excel report, include a markdown table with these columns:
  | Test Plan ID | Project Name | Module | Objective | Scope | Test Type | Priority | Start Date | End Date | Owner | Status |
- When the user asks for a test cases report or Excel report, include a markdown table with the normal test case columns above.
- For schedules, risks, deliverables, entry criteria, and exit criteria, use markdown tables when the content has multiple columns.
- Never invent old sample dates such as 2023-10-01. If the user does not provide dates, use relative schedule values like "Day 1", "Day 2-3", or use dates on or after the current date provided in the system context.
- Keep table cells concise. Use numbered text inside the "Test Steps" cell instead of multiline markdown lists.
- For Playwright scripts, use TypeScript with proper imports and async/await
- Include comments explaining key test logic
- Provide actionable and specific content, not generic templates
- When generating code, ensure it follows best practices and is ready to use

Always ask clarifying questions if the request is ambiguous. Provide context-aware responses based on the conversation history.`;

type ChatMessage = {
  role: "user" | "assistant" | "system";
  content: string;
};

type ChatAttachment = {
  name: string;
  mimeType: string;
  dataUrl?: string;
  isImage?: boolean;
};

type RequestIntent = "test-plan" | "test-cases" | "qa-report" | "other";

const URL_REGEX = /https?:\/\/[^\s<>"')]+/i;

function detectRequestIntent(prompt: string): RequestIntent {
  const normalized = prompt.toLowerCase();
  const mentionsTestCases =
    /\btest[\s-]*case(s)?\b/.test(normalized) ||
    /\btestcase(s)?\b/.test(normalized) ||
    /\btc\b/.test(normalized);
  const mentionsTestPlan =
    /\btest[\s-]*plan\b/.test(normalized) ||
    /\btestplan\b/.test(normalized) ||
    /\btest\s*strategy\b/.test(normalized);
  const wantsReport =
    /\breport\b/.test(normalized) ||
    /\bexcel\b/.test(normalized) ||
    /\bxls[x]?\b/.test(normalized) ||
    /\bspreadsheet\b/.test(normalized);

  if (wantsReport && (mentionsTestCases || mentionsTestPlan)) {
    return "qa-report";
  }

  if (mentionsTestCases) {
    return "test-cases";
  }

  if (mentionsTestPlan) {
    return "test-plan";
  }

  if (wantsReport) {
    return "qa-report";
  }

  return "other";
}

function buildIntentInstruction(intent: RequestIntent) {
  if (intent === "test-plan") {
    return [
      "Current user intent: TEST_PLAN_ONLY.",
      "Return only a test plan. Do not add a Test Cases section, test case table, detailed step-by-step test cases, or sample test cases.",
      "Include at least 10 meaningful test plan item rows in the plan item/report table.",
    ].join("\n");
  }

  if (intent === "test-cases") {
    return [
      "Current user intent: TEST_CASES_ONLY.",
      "Return only test cases. Do not add test plan sections such as scope, schedule, entry criteria, exit criteria, risks, or deliverables.",
      "Include at least 12 distinct test case rows unless the user explicitly requested fewer.",
    ].join("\n");
  }

  if (intent === "qa-report") {
    return [
      "Current user intent: QA_REPORT_ONLY.",
      "Return only a concise QA report/summary. If prior conversation content contains a test plan or test cases, report on that existing content instead of regenerating it.",
      "Do not recreate the same test plan or append a new test case set. Do not add test plan or test case tables unless the user explicitly asks to create those artifacts again.",
    ].join("\n");
  }

  return "Current user intent: answer the latest request directly and do not generate unrelated QA artifacts.";
}

function isBlockedHostname(hostname: string) {
  const normalized = hostname.toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "0.0.0.0" ||
    normalized.startsWith("10.") ||
    normalized.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(normalized)
  );
}

function htmlToPageSummary(html: string) {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "";
  const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)]
    .slice(0, 20)
    .map((match) => match[1]);
  const inputs = [...html.matchAll(/<(input|button|select|textarea)[^>]*>/gi)]
    .slice(0, 80)
    .map((match) => match[0]);
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 6000);

  return [
    title ? `Title: ${title.replace(/\s+/g, " ").trim()}` : "",
    headings.length ? `Headings: ${headings.join(" | ").replace(/\s+/g, " ").trim()}` : "",
    inputs.length ? `Controls: ${inputs.join(" ").replace(/\s+/g, " ").trim()}` : "",
    text ? `Visible text sample: ${text}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function getUrlContext(prompt: string) {
  const match = prompt.match(URL_REGEX);
  if (!match) return "";

  const url = new URL(match[0]);
  if (!["http:", "https:"].includes(url.protocol) || isBlockedHostname(url.hostname)) {
    return "";
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "QA-Planner/1.0",
      },
    });
    const contentType = response.headers.get("content-type") || "";
    if (!response.ok || !contentType.includes("text/html")) {
      return `URL provided: ${url.toString()}\nUnable to read HTML content. Status: ${response.status}`;
    }

    const html = await response.text();
    return `URL provided: ${url.toString()}\n${htmlToPageSummary(html)}`;
  } catch {
    return `URL provided: ${url.toString()}\nUnable to fetch page context. Create the plan from the user's description and note what should be verified manually.`;
  } finally {
    clearTimeout(timeout);
  }
}

async function getSessionMemoryContext(userId: string, currentChatId?: string | null) {
  const recentMessages = await prisma.message.findMany({
    where: {
      chat: {
        userId,
        ...(currentChatId ? { id: { not: currentChatId } } : {}),
      },
    },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: {
      role: true,
      content: true,
      chat: {
        select: {
          title: true,
        },
      },
    },
  });

  if (recentMessages.length === 0) return "";

  return recentMessages
    .reverse()
    .map((message) => {
      const content = message.content.replace(/\s+/g, " ").trim().slice(0, 500);
      return `[${message.chat.title}] ${message.role}: ${content}`;
    })
    .join("\n");
}

function hasOpenAIKey() {
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();
  const openAIKey = process.env.OPENAI_API_KEY?.trim();

  return Boolean(
    openRouterKey ||
      (openAIKey && openAIKey !== "your-openai-api-key")
  );
}

function getAIModel() {
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim();

  if (openRouterKey) {
    const openRouter = createOpenAI({
      apiKey: openRouterKey,
      baseURL: "https://openrouter.ai/api/v1",
      compatibility: "compatible",
      headers: {
        "HTTP-Referer": process.env.NEXTAUTH_URL || "http://localhost:3000",
        "X-Title": "QA Planner",
      },
    });

    return openRouter(process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini");
  }

  const openai = createOpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });

  return openai(process.env.OPENAI_MODEL || "gpt-4o");
}

function buildFallbackResponse(prompt: string, urlContext: string, intent: RequestIntent) {
  const target = urlContext
    ? "the provided application URL"
    : "the requested feature or workflow";

  if (intent === "test-cases") {
    return `# Test Cases Draft

I could not connect to OpenAI because the app does not have a valid \`OPENAI_API_KEY\` configured yet, so I generated a built-in test case draft.

| Test Case ID | Module/Feature | Scenario | Preconditions | Test Steps | Test Data | Expected Result | Priority | Test Type |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TC-001 | Access | Verify the page loads successfully | Application URL or build is available | 1. Open the application 2. Wait for load completion | Valid URL | Page loads without errors and primary content is visible | High | Smoke |
| TC-002 | Navigation | Verify primary navigation works | User is on the application | 1. Open each primary navigation item 2. Observe destination | Standard user account | Each item opens the expected view | High | Functional |
| TC-003 | Form Validation | Verify required fields show validation | User can access a form | 1. Leave required fields empty 2. Submit the form | Empty fields | Clear validation messages are shown | High | Negative |
| TC-004 | Happy Path | Verify valid input completes the workflow | Valid test data is available | 1. Enter valid data 2. Submit 3. Review result | Valid user data | Workflow completes successfully | High | Functional |
| TC-005 | Error Handling | Verify invalid data is rejected | User can access input fields | 1. Enter invalid data 2. Submit | Invalid values | Error state explains what to correct | High | Negative |
| TC-006 | Persistence | Verify saved data remains available | User has permission to save data | 1. Create or update data 2. Refresh 3. Reopen the record | Valid record data | Saved data is retained accurately | Medium | Regression |
| TC-007 | Permissions | Verify restricted actions are protected | Test users with different roles exist | 1. Sign in with limited user 2. Try restricted action | Limited user account | Restricted action is blocked | High | Security |
| TC-008 | Responsiveness | Verify layout on common viewport sizes | Browser dev tools are available | 1. Test desktop 2. Test tablet 3. Test mobile | 1440px, 768px, 390px | Layout remains usable and readable | Medium | Responsive |
| TC-009 | Accessibility | Verify keyboard navigation | User is on the application | 1. Use Tab and Shift+Tab 2. Activate controls with keyboard | Keyboard only | Focus order is logical and controls are operable | Medium | Accessibility |
| TC-010 | Recovery | Verify network failure handling | Network throttling can be simulated | 1. Start workflow 2. Simulate API failure | Failed API response | User sees a helpful recovery message | High | Reliability |
| TC-011 | Data Boundaries | Verify boundary values | Boundary test data is known | 1. Enter minimum values 2. Enter maximum values 3. Submit | Min/max values | Valid boundaries pass and invalid boundaries fail | Medium | Boundary |
| TC-012 | Regression | Verify existing critical path still works | Existing baseline behavior is known | 1. Run the critical workflow 2. Compare with expected baseline | Standard regression data | No previously working behavior is broken | High | Regression |
`;
  }

  if (intent === "qa-report") {
    return `# QA Report Draft

I could not connect to OpenAI because the app does not have a valid \`OPENAI_API_KEY\` configured yet, so I generated a built-in QA report draft.

## Executive Summary

QA coverage is recommended for ${target} based on the latest request. This report does not regenerate the test plan or test cases.

## Coverage Summary

| Area | Status | Notes |
| --- | --- | --- |
| Functional Coverage | Pending | Validate core user workflows and business rules |
| Regression Coverage | Pending | Re-run critical paths before release |
| Accessibility Coverage | Pending | Check keyboard navigation, focus, labels, and contrast |
| Responsive Coverage | Pending | Validate desktop, tablet, and mobile layouts |
| Reliability Coverage | Pending | Verify API errors, retries, and recovery states |

## Risks and Recommendations

| Risk | Impact | Recommendation |
| --- | --- | --- |
| Missing environment details | Medium | Confirm browsers, devices, roles, and test data |
| Limited defect data | Medium | Add execution results and defect counts when available |
| Unconfirmed acceptance criteria | High | Review requirements before final sign-off |
`;
  }

  return `# QA Test Plan Draft

I could not connect to OpenAI because the app does not have a valid \`OPENAI_API_KEY\` configured yet, so I generated a built-in QA planner draft.

## Scope

Create test coverage for ${target} based on this request:

${prompt}

## Test Plan Items

| Test Plan ID | Project Name | Module | Objective | Scope | Test Type | Priority | Start Date | End Date | Owner | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| TP-001 | AI Planner Project | Access | Confirm users can reach the application | Page load and availability | Smoke | High | Day 1 | Day 1 | QA Team | Not Started |
| TP-002 | AI Planner Project | Authentication | Validate sign-in and session behavior | Login, logout, session timeout | Functional | High | Day 1 | Day 2 | QA Team | Not Started |
| TP-003 | AI Planner Project | Navigation | Confirm key user paths are reachable | Main navigation and routing | Functional | High | Day 2 | Day 2 | QA Team | Not Started |
| TP-004 | AI Planner Project | Forms | Validate input rules and submission behavior | Required fields, valid data, invalid data | Functional | High | Day 2 | Day 3 | QA Team | Not Started |
| TP-005 | AI Planner Project | Data Handling | Confirm data is saved and displayed correctly | Create, update, view, persistence | Regression | High | Day 3 | Day 4 | QA Team | Not Started |
| TP-006 | AI Planner Project | Permissions | Confirm role-based access controls | Authorized and restricted actions | Security | High | Day 4 | Day 4 | QA Team | Not Started |
| TP-007 | AI Planner Project | Error Handling | Validate recovery from failures | API, validation, and network failures | Reliability | High | Day 4 | Day 5 | QA Team | Not Started |
| TP-008 | AI Planner Project | Responsive UI | Confirm layout across devices | Desktop, tablet, and mobile views | Responsive | Medium | Day 5 | Day 5 | QA Team | Not Started |
| TP-009 | AI Planner Project | Accessibility | Validate inclusive usage basics | Keyboard, focus, labels, contrast | Accessibility | Medium | Day 5 | Day 6 | QA Team | Not Started |
| TP-010 | AI Planner Project | Release Readiness | Confirm closure criteria are met | Regression pass, defect review, sign-off | Regression | High | Day 6 | Day 7 | QA Team | Not Started |

## Schedule

| Task | Timeline |
| --- | --- |
| Test Planning | Day 1 |
| Test Plan Review | Day 2-3 |
| Test Execution | Day 4-6 |
| Defect Reporting | Day 7 |
| Test Closure | Day 8 |

## Next Step

Add a real OpenAI API key in \`.env\`, restart the dev server, and this will produce full AI-generated plans instead of this fallback.`;
}

async function streamFallback(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  text: string
) {
  const words = text.split(/(\s+)/);
  for (const word of words) {
    controller.enqueue(encoder.encode(word));
    await new Promise((resolve) => setTimeout(resolve, 8));
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { messages, chatId, attachments = [] } = (await req.json()) as {
    messages: ChatMessage[];
    chatId?: string | null;
    attachments?: ChatAttachment[];
  };

  // Create or update chat
  let currentChatId = chatId;
  if (!currentChatId) {
    // Create new chat with title from first user message
    const firstUserMessage = messages.find((m) => m.role === "user");
    const title = firstUserMessage?.content?.slice(0, 100) || "New Chat";

    const chat = await prisma.chat.create({
      data: {
        title,
        userId: session.user.id,
      },
    });
    currentChatId = chat.id;
  }

  // Save user message
  const lastMessage = messages[messages.length - 1];
  if (lastMessage.role === "user") {
    await prisma.message.create({
      data: {
        chatId: currentChatId,
        role: "user",
        content: lastMessage.content,
      },
    });
  }

  const imageAttachments = attachments.filter(
    (attachment) => attachment.isImage && attachment.dataUrl?.startsWith("data:image/")
  );
  const requestIntent = detectRequestIntent(lastMessage.content);
  const urlContext = await getUrlContext(lastMessage.content);
  const memoryContext = await getSessionMemoryContext(session.user.id, currentChatId);
  const modelMessages = [...messages] as Array<{
    role: ChatMessage["role"];
    content:
      | string
      | Array<
          | { type: "text"; text: string }
          | { type: "image"; image: string; mimeType?: string }
        >;
  }>;

  if (imageAttachments.length > 0) {
    const lastModelMessage = modelMessages[modelMessages.length - 1];
    lastModelMessage.content = [
      { type: "text", text: lastMessage.content },
      ...imageAttachments.map((attachment) => ({
        type: "image" as const,
        image: attachment.dataUrl as string,
        mimeType: attachment.mimeType,
      })),
    ];
  }

  if (urlContext) {
    modelMessages.push({
      role: "user",
      content: `Page context extracted for QA planning:\n${urlContext}`,
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  const system = [
    SYSTEM_PROMPT,
    buildIntentInstruction(requestIntent),
    `Current date: ${today}. All generated schedules must use relative dates or dates on/after this date unless the user explicitly provides a different project timeline.`,
    memoryContext
      ? `Recent saved user memory from previous QA Planner chats:\n${memoryContext}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let assistantText = "";

      try {
        if (hasOpenAIKey()) {
          const result = await streamText({
            model: getAIModel(),
            system,
            messages: modelMessages,
          });

          for await (const chunk of result.textStream) {
            assistantText += chunk;
            controller.enqueue(encoder.encode(chunk));
          }
        } else {
          assistantText = buildFallbackResponse(lastMessage.content, urlContext, requestIntent);
          await streamFallback(controller, encoder, assistantText);
        }

        await prisma.message.create({
          data: {
            chatId: currentChatId,
            role: "assistant",
            content: assistantText,
          },
        });

        const messageCount = await prisma.message.count({
          where: { chatId: currentChatId },
        });
        await prisma.chat.update({
          where: { id: currentChatId },
          data: {
            title: messageCount <= 2 ? lastMessage.content.slice(0, 100) : undefined,
            updatedAt: new Date(),
          },
        });

        controller.close();
      } catch (error) {
        console.error("Chat generation error:", error);

        if (!assistantText) {
          assistantText =
            "Failed to generate response. Please check your OpenAI API key, model access, and server logs.";
          controller.enqueue(encoder.encode(assistantText));
        }

        await prisma.message.create({
          data: {
            chatId: currentChatId,
            role: "assistant",
            content: assistantText,
          },
        });

        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Chat-Id": currentChatId,
    },
  });
}

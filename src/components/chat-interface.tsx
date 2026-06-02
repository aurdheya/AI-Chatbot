"use client";

import { useState, useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import {
  Send,
  Loader2,
  Copy,
  Check,
  BrainCircuit,
  Sparkles,
  Paperclip,
  FileSpreadsheet,
  Pencil,
  X,
} from "lucide-react";

interface ChatInterfaceProps {
  chatId: string | null;
  onChatCreated: (chatId: string) => void;
}

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type AttachedFile = {
  id: string;
  name: string;
  content: string;
  mimeType: string;
  dataUrl?: string;
  isImage: boolean;
};

type ReportKind = "test-plan" | "test-cases";

export function ChatInterface({ chatId, onChatCreated }: ChatInterfaceProps) {
  const { data: session, status } = useSession();
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportOption, setReportOption] = useState<{
    messageId: string;
    kind: ReportKind;
    content: string;
  } | null>(null);
  const [profilePhotoFailed, setProfilePhotoFailed] = useState(false);
  const profilePhotoSrc =
    session?.user && status === "authenticated"
      ? session.user.image ||
        `/api/profile-photo?user=${encodeURIComponent(
          session.user.email || session.user.id
        )}`
      : "";
  const userInitial =
    session?.user?.name?.trim().charAt(0).toUpperCase() ||
    session?.user?.email?.trim().charAt(0).toUpperCase() ||
    "U";

  // Load existing chat messages
  useEffect(() => {
    if (chatId) {
      setReportOption(null);
      fetch(`/api/chats/${chatId}/messages`)
        .then((res) => res.json())
        .then((data) => {
          if (Array.isArray(data)) {
            setMessages(
              data.map((m: { id: string; role: string; content: string }) => ({
                id: m.id,
                role: m.role as "user" | "assistant",
                content: m.content,
              }))
            );
          }
        });
    } else {
      setMessages([]);
      setReportOption(null);
    }
  }, [chatId]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    setProfilePhotoFailed(false);
  }, [session?.user?.email, status]);

  // Auto-resize textarea
  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`;
  };

  const resizeInput = () => {
    requestAnimationFrame(() => {
      if (!inputRef.current) return;
      inputRef.current.style.height = "auto";
      inputRef.current.style.height = `${Math.min(inputRef.current.scrollHeight, 200)}px`;
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if ((input.trim() || attachedFiles.length > 0) && !isLoading) {
        submitMessage();
      }
    }
  };

  const buildPromptWithFiles = (text: string) => {
    if (attachedFiles.length === 0) return text;

    const fileContext = attachedFiles
      .map(
        (file) => {
          if (file.isImage) {
            return `Image: ${file.name} (${file.mimeType}). Use the attached image as visual context for this request.`;
          }

          return `File: ${file.name}\n\`\`\`\n${file.content || "No readable text content found."}\n\`\`\``;
        }
      )
      .join("\n\n");

    return `${text || "Please review the attached content."}\n\nAttached content:\n${fileContext}`;
  };

  const submitMessage = async () => {
    const text = input.trim();
    if ((!text && attachedFiles.length === 0) || isLoading) return;
    const prompt = buildPromptWithFiles(text);
    const imageAttachments = attachedFiles.filter((file) => file.isImage && file.dataUrl);
    const reportKind = detectReportRequest(text);

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: prompt,
    };
    const nextMessages = [...messages, userMessage];

    setMessages(nextMessages);
    setInput("");
    setAttachedFiles([]);
    setError(null);
    setIsLoading(true);
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }

    const assistantMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "",
    };

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId, messages: nextMessages, attachments: imageAttachments }),
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Failed to generate response.");
      }

      const newChatId = response.headers.get("X-Chat-Id");
      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error("No response stream received.");
      }

      const decoder = new TextDecoder();
      let assistantContent = "";
      setMessages((current) => [...current, assistantMessage]);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        assistantContent += decoder.decode(value, { stream: true });
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessage.id
              ? { ...message, content: assistantContent }
              : message
          )
        );
      }

      const finalChunk = decoder.decode();
      if (finalChunk) {
        assistantContent += finalChunk;
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessage.id
              ? { ...message, content: assistantContent }
              : message
          )
        );
      }

      if (newChatId && !chatId) {
        onChatCreated(newChatId);
      }

      if (reportKind) {
        setReportOption({
          messageId: assistantMessage.id,
          kind: reportKind,
          content: getReportExportContent(reportKind, assistantContent, messages),
        });
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.";
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = async (text: string, id: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const insertTextAtCursor = (text: string) => {
    const textarea = inputRef.current;
    if (!textarea) {
      setInput((current) => `${current}${text}`);
      return;
    }

    const start = textarea.selectionStart ?? input.length;
    const end = textarea.selectionEnd ?? input.length;
    const nextInput = `${input.slice(0, start)}${text}${input.slice(end)}`;
    const nextCursorPosition = start + text.length;

    setInput(nextInput);
    setError(null);
    textarea.focus();
    resizeInput();
    requestAnimationFrame(() => {
      textarea.setSelectionRange(nextCursorPosition, nextCursorPosition);
    });
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files ?? []);
    const imageFiles = files.filter((file) => file.type.startsWith("image/"));
    if (imageFiles.length > 0) {
      event.preventDefault();
      void addAttachedFiles(imageFiles);
      return;
    }

    const text = event.clipboardData.getData("text/plain");
    if (!text) return;

    event.preventDefault();
    insertTextAtCursor(text);
  };

  const editPrompt = (content: string) => {
    setInput(content);
    inputRef.current?.focus();
    resizeInput();
  };

  const readAttachedFile = (file: File) =>
    new Promise<AttachedFile>((resolve) => {
      const reader = new FileReader();
      const isImage = file.type.startsWith("image/");

      reader.onload = () => {
        resolve({
          id: crypto.randomUUID(),
          name: file.name,
          content: isImage ? "" : typeof reader.result === "string" ? reader.result : "",
          mimeType: file.type || "application/octet-stream",
          dataUrl: isImage && typeof reader.result === "string" ? reader.result : undefined,
          isImage,
        });
      };
      reader.onerror = () => {
        resolve({
          id: crypto.randomUUID(),
          name: file.name,
          content: "",
          mimeType: file.type || "application/octet-stream",
          isImage,
        });
      };

      if (isImage) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    });

  const addAttachedFiles = async (files: File[]) => {
    const readFiles = await Promise.all(
      files.map((file) => readAttachedFile(file))
    );

    setAttachedFiles((current) => [...current, ...readFiles]);
    inputRef.current?.focus();
  };

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    await addAttachedFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };

  const removeAttachedFile = (fileId: string) => {
    setAttachedFiles((current) => current.filter((file) => file.id !== fileId));
  };

  const escapeExcelCell = (value: string): string =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const stripMarkdown = (value: string): string =>
    value
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[#*_`>|-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  const detectReportRequest = (text: string): ReportKind | null => {
    const normalized = text.toLowerCase();
    const mentionsTestCases =
      /\btest[\s-]*case(s)?\b/.test(normalized) ||
      /\btestcase(s)?\b/.test(normalized) ||
      /\btc\b/.test(normalized);
    const mentionsTestPlan =
      /\btest[\s-]*plan\b/.test(normalized) ||
      /\btestplan\b/.test(normalized) ||
      /\bplan\b/.test(normalized);
    const wantsReport =
      /\breport\b/.test(normalized) ||
      /\bexcel\b/.test(normalized) ||
      /\bxls[x]?\b/.test(normalized) ||
      /\bspreadsheet\b/.test(normalized);

    if (!wantsReport) return null;
    if (mentionsTestCases) return "test-cases";
    if (mentionsTestPlan) return "test-plan";
    return "test-plan";
  };

  const parseMarkdownTables = (content: string): Record<string, string>[] => {
    const lines = content.split("\n");
    const rows: Record<string, string>[] = [];

    for (let i = 0; i < lines.length - 1; i += 1) {
      if (!lines[i].trim().startsWith("|") || !isTableSeparator(lines[i + 1].trim())) {
        continue;
      }

      const headers = parseTableRow(lines[i]).map(stripMarkdown);
      i += 2;

      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = parseTableRow(lines[i]);
        const row = headers.reduce<Record<string, string>>((acc, header, index) => {
          acc[header] = stripMarkdown(cells[index] ?? "");
          return acc;
        }, {});

        if (Object.values(row).some(Boolean)) rows.push(row);
        i += 1;
      }
    }

    return rows;
  };

  const readReportCell = (row: Record<string, string>, ...names: string[]) => {
    const key = Object.keys(row).find((header) =>
      names.some((name) => header.toLowerCase().includes(name))
    );
    return key ? row[key] : "";
  };

  const contentHasReportTable = (content: string, reportKind: ReportKind) => {
    const tableRows = parseMarkdownTables(content);

    return tableRows.some((row) => {
      const headers = Object.keys(row).map((header) => header.toLowerCase());
      if (reportKind === "test-cases") {
        return headers.some((header) => header.includes("test case") || header === "id" || header.includes("case id"));
      }

      return headers.some((header) => header.includes("test plan") || header.includes("plan id"));
    });
  };

  const getReportExportContent = (
    reportKind: ReportKind,
    assistantContent: string,
    priorMessages: ChatMessage[]
  ) => {
    const previousMatchingContent = [...priorMessages]
      .reverse()
      .find(
        (message) =>
          message.role === "assistant" &&
          contentHasReportTable(message.content, reportKind)
      )?.content;

    if (previousMatchingContent) return previousMatchingContent;
    if (contentHasReportTable(assistantContent, reportKind)) return assistantContent;
    return assistantContent;
  };

  const getProjectName = (content: string): string => {
    const projectLine =
      content.match(/(?:project\s*name|application|app)\s*[:|-]\s*([^\n|]+)/i)?.[1] ??
      content.match(/^#\s+(.+)$/m)?.[1] ??
      content.match(/^##\s+(.+)$/m)?.[1] ??
      "";

    const cleaned = stripMarkdown(projectLine).replace(/^qa\s+test\s+plan\s*(for)?\s*/i, "").trim();
    return cleaned || "AI Planner Project";
  };

  const extractSection = (content: string, title: string) => {
    const pattern = new RegExp(`(?:^|\\n)#{1,3}\\s*(?:\\d+\\.\\s*)?${title}\\s*\\n([\\s\\S]*?)(?=\\n#{1,3}\\s|$)`, "i");
    return stripMarkdown(content.match(pattern)?.[1] ?? "");
  };

  const buildTestCaseReportRows = (content: string): string[][] => {
    const tableRows = parseMarkdownTables(content);
    const projectName = getProjectName(content);
    const mappedRows = tableRows
      .map((row, index) => [
        readReportCell(row, "test case id", "case id", "id") || `TC-${String(index + 1).padStart(3, "0")}`,
        readReportCell(row, "project name", "project") || projectName,
        readReportCell(row, "module", "feature"),
        readReportCell(row, "scenario", "title", "description"),
        readReportCell(row, "precondition"),
        readReportCell(row, "test steps", "steps"),
        readReportCell(row, "test data", "data"),
        readReportCell(row, "expected result", "expected"),
        readReportCell(row, "priority") || "Medium",
        readReportCell(row, "test type", "type") || "Functional",
        readReportCell(row, "status") || "Not Run",
      ])
      .filter((row) => row.some((cell) => cell.trim()));

    if (mappedRows.length > 0) return mappedRows;

    const candidates = content
      .split("\n")
      .map(stripMarkdown)
      .filter((line) => line.length > 12)
      .slice(0, 30);

    return candidates.map((line, index) => [
      `TC-${String(index + 1).padStart(3, "0")}`,
      projectName,
      "General",
      line.length > 90 ? `${line.slice(0, 87)}...` : line,
      "Application is accessible and test data is ready.",
      line,
      "As required",
      "Verify the application behaves as described.",
      "Medium",
      "Functional",
      "Not Run",
    ]);
  };

  const buildTestPlanReportRows = (content: string): string[][] => {
    const tableRows = parseMarkdownTables(content);
    const projectName = getProjectName(content);
    const expandSingleTestPlanRow = (row: string[]) => {
      const moduleName = row[2] || "General";
      const objective =
        row[3] || "Confirm functionality, reliability, and user experience meet expectations.";
      const scope = row[4] || "Validate the requested module or workflow.";
      const testType = row[5] || "Functional / Regression";
      const priority = row[6] || "High";
      const owner = row[9] || "QA Team";
      const status = row[10] || "Not Started";
      const planAreas = [
        ["Access and Availability", "Confirm the application page is reachable and stable", "Page load, availability, and visible primary UI"],
        ["Functional Flow", objective, scope],
        ["Input Validation", "Validate required fields, formats, and boundary inputs", "Positive, negative, and boundary validation rules"],
        ["Authentication and Session", "Confirm login, logout, and session behavior", "Valid login, invalid login, logout, timeout, and session persistence"],
        ["Navigation", "Confirm users can move through expected paths", "Menus, links, redirects, and browser navigation"],
        ["Data Handling", "Confirm submitted and displayed data remains accurate", "Create, update, view, refresh, and persistence behavior"],
        ["Security and Permissions", "Confirm restricted actions are protected", "Role permissions, unauthorized access, and sensitive data exposure"],
        ["Error Handling", "Confirm clear recovery paths for failures", "Validation errors, API failures, and network interruptions"],
        ["Responsive UI", "Confirm layout remains usable across devices", "Desktop, tablet, and mobile viewport behavior"],
        ["Accessibility and Release Readiness", "Confirm baseline accessibility and closure criteria", "Keyboard use, focus order, labels, contrast, defect review, and sign-off"],
      ];

      return planAreas.map((area, index) => [
        `TP-${String(index + 1).padStart(3, "0")}`,
        row[1] || projectName,
        moduleName === "General" ? area[0] : `${moduleName} - ${area[0]}`,
        area[1],
        area[2],
        index === 0 ? "Smoke" : index >= 8 ? "Responsive / Accessibility" : testType,
        index === 8 ? "Medium" : priority,
        row[7] || `Day ${Math.min(index + 1, 6)}`,
        row[8] || `Day ${Math.min(index + 2, 10)}`,
        owner,
        status,
      ]);
    };
    const reportRows = tableRows
      .map((row, index) => [
        readReportCell(row, "test plan id", "plan id", "id") || `TP-${String(index + 1).padStart(3, "0")}`,
        readReportCell(row, "project name", "project") || projectName,
        readReportCell(row, "module", "feature"),
        readReportCell(row, "objective"),
        readReportCell(row, "scope"),
        readReportCell(row, "test type", "type"),
        readReportCell(row, "priority"),
        readReportCell(row, "start date", "start"),
        readReportCell(row, "end date", "end"),
        readReportCell(row, "owner", "assigned"),
        readReportCell(row, "status"),
      ])
      .filter((row) => row.slice(2).some((cell) => cell.trim()));

    if (reportRows.length > 0 && reportRows.some((row) => row[3] || row[4])) {
      if (reportRows.length === 1) {
        return expandSingleTestPlanRow(reportRows[0]);
      }

      return reportRows.map((row) => [
        row[0],
        row[1] || projectName,
        row[2] || "General",
        row[3] || "Confirm functionality, reliability, and user experience meet expectations.",
        row[4] || "Validate the requested module or workflow.",
        row[5] || "Functional / Regression",
        row[6] || "High",
        row[7],
        row[8],
        row[9] || "QA Team",
        row[10] || "Not Started",
      ]);
    }

    const moduleNames = Array.from(
      new Set(
        tableRows
          .map((row) => readReportCell(row, "module", "feature"))
          .filter(Boolean)
      )
    );

    const scope = extractSection(content, "Scope") || "Validate the requested module or workflow.";
    const objective = extractSection(content, "Objective") || extractSection(content, "Objectives") || "Confirm functionality, reliability, and user experience meet expectations.";
    const testType = tableRows
      .map((row) => readReportCell(row, "test type", "type"))
      .find(Boolean) || "Functional / Regression";
    const priority = tableRows
      .map((row) => readReportCell(row, "priority"))
      .find(Boolean) || "High";

    const modules = moduleNames.length > 0 ? moduleNames : ["General"];
    return modules.map((moduleName, index) => [
      `TP-${String(index + 1).padStart(3, "0")}`,
      projectName,
      moduleName,
      objective,
      scope,
      testType,
      priority,
      "",
      "",
      "QA Team",
      "Not Started",
    ]);
  };

  const buildExcelTable = (headers: string[], rows: string[][]) => `
  <table>
    <tr>${headers.map((header) => `<th>${escapeExcelCell(header)}</th>`).join("")}</tr>
    ${rows
      .map(
        (row) =>
          `<tr>${headers
            .map((_, index) => `<td>${escapeExcelCell(row[index] ?? "")}</td>`)
            .join("")}</tr>`
      )
      .join("")}
  </table>`;

  const downloadExcelFile = (tables: string[], filename: string) => {
    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    table { border-collapse: collapse; font-family: Calibri, Arial, sans-serif; font-size: 11pt; }
    th { background: #ffffff; color: #000000; font-weight: 700; text-align: left; }
    th, td { border: 1px solid #d0d0d0; padding: 4px 6px; vertical-align: top; mso-number-format: "\\@"; }
    td { background: #ffffff; color: #111827; }
    .section-break td { border: none; height: 18px; }
  </style>
</head>
<body>
  ${tables.join('<table class="section-break"><tr><td></td></tr></table>')}
</body>
</html>`;

    const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setError(null);
  };

  const downloadExcelReport = (content: string, reportKind: ReportKind) => {
    const date = new Date().toISOString().slice(0, 10);
    const testPlanHeaders = [
      "Test Plan ID",
      "Project Name",
      "Module",
      "Objective",
      "Scope",
      "Test Type",
      "Priority",
      "Start Date",
      "End Date",
      "Owner",
      "Status",
    ];
    const testCaseHeaders = [
      "Test Case ID",
      "Project Name",
      "Module",
      "Scenario",
      "Preconditions",
      "Test Steps",
      "Test Data",
      "Expected Result",
      "Priority",
      "Test Type",
      "Status",
    ];

    if (reportKind === "test-cases") {
      downloadExcelFile(
        [buildExcelTable(testCaseHeaders, buildTestCaseReportRows(content))],
        `test-cases-report-${date}.xls`
      );
      return;
    }

    downloadExcelFile(
      [buildExcelTable(testPlanHeaders, buildTestPlanReportRows(content))],
      `test-plan-report-${date}.xls`
    );
  };

  // Format message content with markdown-like rendering
  const renderContent = (content: string | undefined) => {
    const text = content ?? "";
    // Split by code blocks
    const parts = text.split(/(```[\s\S]*?```)/g);
    return parts.map((part, i) => {
      if (part.startsWith("```")) {
        const lines = part.slice(3, -3).split("\n");
        const language = lines[0] || "text";
        const code = lines.slice(1).join("\n");
        return (
          <div key={i} className="code-block">
            <div className="code-block-header">
              <span className="code-block-lang">{language}</span>
              <button onClick={() => copyToClipboard(code, `code-${i}`)} className="code-copy-btn">
                {copiedId === `code-${i}` ? (<Check size={14} />) : (<Copy size={14} />)}
              </button>
            </div>
            <pre className="code-block-content"><code>{code}</code></pre>
          </div>
        );
      }
      // Basic markdown: bold, headers, lists, tables
      return (
        <div key={i} className="prose-content" dangerouslySetInnerHTML={{ __html: formatMarkdown(part) }} />
      );
    });
  };

  const escapeHtml = (value: string): string =>
    value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");

  const formatInlineMarkdown = (value: string): string =>
    escapeHtml(value)
      .replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>')
      .replace(/\*\*\*(.*?)\*\*\*/g, "<strong><em>$1</em></strong>")
      .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
      .replace(/\*(.*?)\*/g, "<em>$1</em>");

  const isTableSeparator = (line: string): boolean =>
    /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line);

  const parseTableRow = (line: string): string[] =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  const formatMarkdown = (text: string): string => {
    const lines = text.split("\n");
    const html: string[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i].trim();

      if (!line) {
        i += 1;
        continue;
      }

      if (line.startsWith("|") && lines[i + 1] && isTableSeparator(lines[i + 1].trim())) {
        const headers = parseTableRow(line);
        const rows: string[][] = [];
        i += 2;

        while (i < lines.length && lines[i].trim().startsWith("|")) {
          rows.push(parseTableRow(lines[i]));
          i += 1;
        }

        html.push(
          `<div class="md-table-wrap"><table class="md-table"><thead><tr>${headers
            .map((header) => `<th>${formatInlineMarkdown(header)}</th>`)
            .join("")}</tr></thead><tbody>${rows
            .map(
              (row) =>
                `<tr>${row
                  .map((cell) => `<td>${formatInlineMarkdown(cell)}</td>`)
                  .join("")}</tr>`
            )
            .join("")}</tbody></table></div>`
        );
        continue;
      }

      if (line.startsWith("### ")) {
        html.push(`<h3 class="md-h3">${formatInlineMarkdown(line.slice(4))}</h3>`);
      } else if (line.startsWith("## ")) {
        html.push(`<h2 class="md-h2">${formatInlineMarkdown(line.slice(3))}</h2>`);
      } else if (line.startsWith("# ")) {
        html.push(`<h1 class="md-h1">${formatInlineMarkdown(line.slice(2))}</h1>`);
      } else if (/^[-*]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^[-*]\s+/, ""))}</li>`);
          i += 1;
        }
        html.push(`<ul class="md-list">${items.join("")}</ul>`);
        continue;
      } else if (/^\d+\.\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
          i += 1;
        }
        html.push(`<ol class="md-list md-list-ordered">${items.join("")}</ol>`);
        continue;
      } else {
        html.push(`<p class="md-p">${formatInlineMarkdown(line)}</p>`);
      }

      i += 1;
    }

    return html.join("");
  };

  return (
    <div className="chat-container">
      {/* Messages Area */}
      <div className="chat-messages" id="chat-messages">
        {messages.length === 0 ? (
          <div className="chat-welcome">
            <div className="chat-welcome-icon">
              <BrainCircuit size={48} />
            </div>
            <h1 className="chat-welcome-title">AI Planner Chat</h1>
            <p className="chat-welcome-subtitle">
              Your AI-powered companion for test planning and QA reports
            </p>
          </div>
        ) : (
          messages.map((message) => (
            <div
              key={message.id}
              className={`message ${
                message.role === "user" ? "message-user" : "message-assistant"
              }`}
            >
              <div className="message-avatar">
                {message.role === "user" ? (
                  profilePhotoSrc && !profilePhotoFailed ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={profilePhotoSrc}
                      alt="Profile"
                      className="avatar-user avatar-user-image"
                      onError={() => setProfilePhotoFailed(true)}
                    />
                  ) : (
                    <div className="avatar-user">{userInitial}</div>
                  )
                ) : (
                  <div className="avatar-assistant">
                    <Sparkles size={18} />
                  </div>
                )}
              </div>
              <div className="message-body">
                <div className="message-role">
                  {message.role === "user" ? "You" : "QA Planner"}
                </div>
                <div className="message-content">
                  {message.role === "assistant" && isLoading && !message.content ? (
                    <div className="typing-indicator">
                      <span></span>
                      <span></span>
                      <span></span>
                    </div>
                  ) : (
                    renderContent(message.content)
                  )}
                </div>
                <div className="message-actions">
                  {message.role === "user" && (
                    <button
                      onClick={() => editPrompt(message.content)}
                      className="message-copy-btn"
                      title="Edit prompt"
                    >
                      <Pencil size={14} /> Edit
                    </button>
                  )}
                  <button
                    onClick={() => copyToClipboard(message.content, message.id)}
                    className="message-copy-btn"
                    title="Copy message"
                  >
                    {copiedId === message.id ? (
                      <>
                        <Check size={14} /> Copied
                      </>
                    ) : (
                      <>
                        <Copy size={14} /> Copy
                      </>
                    )}
                  </button>
                  {message.role === "assistant" && reportOption?.messageId === message.id && (
                    <button
                      onClick={() => downloadExcelReport(reportOption.content, reportOption.kind)}
                      className="message-copy-btn"
                      title={
                        reportOption.kind === "test-cases"
                          ? "Export test cases report"
                          : "Export test plan report"
                      }
                    >
                      <FileSpreadsheet size={14} />
                      {reportOption.kind === "test-cases"
                        ? "Export Test Cases"
                        : "Export Test Plan"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
        {isLoading && messages[messages.length - 1]?.role === "user" && (
          <div className="message message-assistant">
            <div className="message-avatar">
              <div className="avatar-assistant">
                <Sparkles size={18} />
              </div>
            </div>
            <div className="message-body">
              <div className="message-role">QA Planner</div>
              <div className="typing-indicator">
                <span></span>
                <span></span>
                <span></span>
              </div>
            </div>
          </div>
        )}
        {error && (
          <div className="message message-assistant">
            <div className="message-avatar">
              <div className="avatar-assistant">
                <Sparkles size={18} />
              </div>
            </div>
            <div className="message-body">
              <div className="message-role">QA Planner</div>
              <div className="message-content">{error}</div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="chat-input-container">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitMessage();
          }}
          className="chat-input-form"
        >
          <div className="chat-input-wrapper">
            {attachedFiles.length > 0 && (
              <div className="attached-files">
                {attachedFiles.map((file) => (
                  <span key={file.id} className="attached-file">
                    {file.dataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={file.dataUrl} alt="" className="attached-file-preview" />
                    ) : (
                      <Paperclip size={13} />
                    )}
                    <span className="attached-file-name">{file.name}</span>
                    <button
                      type="button"
                      onClick={() => removeAttachedFile(file.id)}
                      className="attached-file-remove"
                      title="Remove file"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="chat-input-row">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={handleFileSelect}
                className="chat-file-input"
                id="chat-file-input"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="chat-tool-btn"
                title="Upload document/screenshot"
                disabled={isLoading}
              >
                <Paperclip size={18} />
              </button>
              <textarea
                ref={inputRef}
                value={input ?? ""}
                onChange={handleTextareaChange}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder="Ask me to create test plans, test cases, and QA reports..."
                className="chat-input"
                id="chat-input"
                rows={1}
                disabled={isLoading}
              />
              <button
                type="submit"
                disabled={(!input?.trim() && attachedFiles.length === 0) || isLoading}
                className="chat-send-btn"
                id="send-message-button"
                title="Send message"
              >
                {isLoading ? (
                  <Loader2 size={20} className="spin" />
                ) : (
                  <Send size={20} />
                )}
              </button>
            </div>
          </div>
          <p className="chat-disclaimer">
            QA Planner can make mistakes. Review generated test plans and scripts carefully.
          </p>
        </form>
      </div>
    </div>
  );
}



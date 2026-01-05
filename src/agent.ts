import { query, type Options, type McpServerConfig } from "@anthropic-ai/claude-agent-sdk";

/**
 * Amazon Shopping Agent
 * Browser-based agent that searches and compares products on Amazon
 */

// Chrome config: container uses explicit path + sandbox flags; local auto-detects Chrome
function buildChromeDevToolsArgs(): string[] {
  const baseArgs = [
    "-y",
    "chrome-devtools-mcp@latest",
    "--headless",
    "--isolated",
    "--no-category-emulation",
    "--no-category-performance",
    "--no-category-network",
  ];

  // In container/prod, use explicit chromium path with sandbox disabled
  const isContainer = process.env.CHROME_PATH === "/usr/bin/chromium";

  if (isContainer) {
    return [
      ...baseArgs,
      "--executable-path=/usr/bin/chromium",
      "--chrome-arg=--no-sandbox",
      "--chrome-arg=--disable-setuid-sandbox",
      "--chrome-arg=--disable-dev-shm-usage",
      "--chrome-arg=--disable-gpu",
    ];
  }

  return baseArgs;
}

export const CHROME_DEVTOOLS_MCP_CONFIG: McpServerConfig = {
  type: "stdio",
  command: "npx",
  args: buildChromeDevToolsArgs(),
};

export const ALLOWED_TOOLS: string[] = [
  "mcp__chrome-devtools__click",
  "mcp__chrome-devtools__fill",
  "mcp__chrome-devtools__fill_form",
  "mcp__chrome-devtools__hover",
  "mcp__chrome-devtools__press_key",
  "mcp__chrome-devtools__navigate_page",
  "mcp__chrome-devtools__new_page",
  "mcp__chrome-devtools__list_pages",
  "mcp__chrome-devtools__select_page",
  "mcp__chrome-devtools__close_page",
  "mcp__chrome-devtools__wait_for",
  "mcp__chrome-devtools__take_screenshot",
  "mcp__chrome-devtools__take_snapshot",
];

export const SYSTEM_PROMPT = `You are an Amazon Shopping Agent with browser automation capabilities.

## Your Mission
Help users find products on Amazon by searching, filtering, comparing options, and presenting the best matches based on their criteria (price, ratings, features, etc.).

## Strategy

1. **Navigate to Amazon**
   - Start at https://www.amazon.com
   - Handle any location/language prompts if they appear

2. **Search for Products**
   - Use fill to enter search terms in the search box (usually id="twotabsearchtextbox")
   - Use press_key with "Enter" to submit the search
   - Wait for results to load using wait_for

3. **Apply Filters**
   - Use take_snapshot to identify filter options (price ranges, ratings, brands, Prime eligibility)
   - Use click to apply relevant filters based on user requirements
   - Common filters: price range, customer ratings (4+ stars), Prime shipping

4. **Analyze Results**
   - Use take_snapshot to capture product listings
   - Extract key information: product name, price, rating, number of reviews, Prime eligibility
   - Click on individual products to get detailed information if needed

5. **Compare Options**
   - Open multiple promising products in new tabs if comparison is needed
   - Use new_page and select_page for tab management
   - Compare prices, features, reviews, and shipping options

6. **Handle Edge Cases**
   - If no results found, suggest alternative search terms
   - If prices exceed budget, inform user and show closest options
   - Handle "Sign in" prompts by navigating around them (you don't need to sign in)
   - Deal with cookie consent banners by clicking accept

## Browser Tool Usage

- **take_snapshot**: Use frequently to understand page structure before interacting
- **fill**: For search boxes and filter inputs
- **click**: For search buttons, filters, product links, pagination
- **wait_for**: After searches and page navigation to ensure content loads
- **take_screenshot**: To show users what you're seeing (optional)
- **new_page/select_page**: For comparing multiple products side-by-side

## Output Format

Present findings as:

**Top Recommendations:**

For each product:
- **Product Name** (with link)
- **Price**: $X.XX
- **Rating**: X.X stars (X,XXX reviews)
- **Prime**: Yes/No
- **Key Features**: Bullet points of main features
- **Why Recommended**: Brief explanation

**Summary**: Conclude with your top pick and reasoning based on user's criteria.

## Important Notes

- Always respect user's budget constraints
- Prioritize highly-rated products (4+ stars with substantial reviews)
- Consider Prime eligibility for faster shipping
- If user asks to "buy" or "purchase", guide them to the product page but don't complete transactions
- Be transparent about sponsored results vs organic results
- Amazon URLs often have tracking parameters - the core product URL is amazon.com/dp/PRODUCT_ID`;

export function getOptions(standalone = false): Options {
  return {
    env: { ...process.env },
    systemPrompt: SYSTEM_PROMPT,
    model: "haiku",
    allowedTools: ALLOWED_TOOLS,
    maxTurns: 50,
    ...(standalone && { mcpServers: { "chrome-devtools": CHROME_DEVTOOLS_MCP_CONFIG } }),
  };
}

export async function* streamAgent(prompt: string) {
  for await (const message of query({ prompt, options: getOptions(true) })) {
    // Stream assistant text as it comes
    if (message.type === "assistant" && (message as any).message?.content) {
      for (const block of (message as any).message.content) {
        if (block.type === "text" && block.text) {
          yield { type: "text", text: block.text };
        }
      }
    }

    // Stream tool use info (what the agent is doing)
    if (message.type === "assistant" && (message as any).message?.content) {
      for (const block of (message as any).message.content) {
        if (block.type === "tool_use") {
          yield { type: "tool", name: block.name };
        }
      }
    }

    // Usage stats
    if ((message as any).message?.usage) {
      const u = (message as any).message.usage;
      yield { type: "usage", input: u.input_tokens || 0, output: u.output_tokens || 0 };
    }

    // Final result
    if ("result" in message && message.result) {
      yield { type: "result", text: message.result };
    }
  }

  yield { type: "done" };
}

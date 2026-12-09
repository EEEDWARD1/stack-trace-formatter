# Stack Trace Reader

## Design overview

This is a static, dependency-free browser utility for reading raw .NET exception text stored in logs. It decodes common escaped newline/tab sequences, parses exception headers and stack frames into JSON, normalizes async state-machine methods, marks configured application namespaces, and renders either a readable view or structured JSON. Framework frames can be collapsed while keeping their counts and expandable context. All processing happens in the browser; the page makes no requests with the pasted trace.

Cloudflare Pages serves static files and does not execute .NET. The formatter therefore runs in JavaScript in the browser, and supports logs emitted by old .NET Framework applications as well as current .NET. If the formatter must also be callable inside the Foxtons .NET monolith, a separate C# library targeting a selected runtime should be added; one assembly cannot span .NET Framework 2.0 (2005) through .NET 10, and .NET code cannot execute in a static Pages deployment.

## Run locally

Serve this directory with any static file server, for example `python3 -m http.server 8080`, then open `http://localhost:8080`. For tests, run `npm test` with Node.js 18+.

Enter one or more comma-separated namespace prefixes in the application prefix field (for example `Foxtons, MyCompany.Services`). The sample button loads a nested async exception. “View as JSON” exposes the parsed tree for export or integration.

## Example input

```text
System.InvalidOperationException: Could not load property data\r\n ---> System.Net.Http.HttpRequestException: The request timed out\n   at Foxtons.Property.ApiClient.<GetPropertyAsync>d__12.MoveNext() in C:\src\Property\ApiClient.cs:line 84\n--- End of stack trace from previous location ---\n   at Foxtons.Property.PropertyService.GetAsync(Int32 id) in C:\src\Property\PropertyService.cs:line 41\n   --- End of inner exception stack trace ---
```

With `Foxtons` configured, the readable output is:

```text
System.InvalidOperationException: Could not load property data
  at Foxtons.Property.ApiClient.GetPropertyAsync() [async] in C:\src\Property\ApiClient.cs:line 84
  --- End of stack trace from previous location ---
  at Foxtons.Property.PropertyService.GetAsync(Int32 id) in C:\src\Property\PropertyService.cs:line 41
  --- End of inner exception stack trace ---
  System.Net.Http.HttpRequestException: The request timed out
```

The structured view preserves frame categories and locations. The parser is intentionally forgiving: unknown lines remain visible as text, and incomplete records do not stop formatting. Framework exception nesting and aggregate grouping vary by logger; recognized `--->` inner exception entries are attached to the current exception.

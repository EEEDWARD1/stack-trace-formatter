import test from 'node:test';
import assert from 'node:assert/strict';
import { unescapeLog, parseTrace, formatPlain } from '../src/formatter.js';

test('handles null, empty, and escaped line endings', () => {
  assert.equal(unescapeLog(null), '');
  assert.equal(unescapeLog('a\\r\\nb\\nc\\t!'), 'a\nb\nc\t!');
});

test('parses normal frames and locations with optional pdb line numbers', () => {
  const parsed = parseTrace('System.Exception: failed\n   at Acme.Service.Run() in /src/Service.cs:line 27\n   at System.Object.Invoke()');
  assert.equal(parsed.exceptions.length, 1);
  assert.equal(parsed.exceptions[0].frames[0].location.line, 27);
  assert.equal(parsed.exceptions[0].frames[1].location, null);
  assert.match(formatPlain(parsed), /1 framework\/third-party frame collapsed/);
});

test('normalizes async state-machine frame and marks configured application code', () => {
  const parsed = parseTrace('System.InvalidOperationException: failed\n   at Acme.Web.Controller.<OpenAsync>d__4.MoveNext() in C:\\src\\Controller.cs:line 9', { applicationPrefixes: ['Acme'] });
  const frame = parsed.exceptions[0].frames[0];
  assert.equal(frame.method, 'Acme.Web.Controller.OpenAsync() [async]');
  assert.equal(frame.category, 'application');
  assert.equal(frame.location.line, 9);
});

test('retains chained exceptions, aggregate inner exceptions, and previous-location markers', () => {
  const parsed = parseTrace('System.AggregateException: multiple failures\n ---> System.TimeoutException: timed out\n   at Acme.Worker.Run()\n--- End of stack trace from previous location ---\n ---> System.IO.IOException: unavailable\n   at System.IO.File.Open()');
  assert.equal(parsed.exceptions[0].children.length, 1);
  assert.ok(parsed.exceptions[0].children[0].frames.some(f => f.type === 'marker'));
  assert.equal(parsed.exceptions[0].children[0].children.length, 1);
  assert.match(formatPlain(parsed), /System.TimeoutException/);
  assert.match(formatPlain(parsed), /End of stack trace from previous location/);
});

test('keeps malformed and truncated text instead of throwing', () => {
  const parsed = parseTrace('partial record with no recognizable header\n   at Acme.Type.Method()\nSystem.InvalidOperationException:');
  assert.ok(parsed.exceptions.length > 0);
  assert.match(formatPlain(parsed), /partial record/);
  assert.doesNotThrow(() => parseTrace('System.Exception:'));
});

test('splits unrelated exception headers in a concatenated log blob', () => {
  const parsed = parseTrace('System.Exception: first\n at Acme.A()\nSystem.ArgumentException: second\n at Acme.B()');
  assert.equal(parsed.exceptions.length, 2);
});

test('keeps AggregateException numbered inner exceptions as siblings', () => {
  const trace = `System.AggregateException: One or more errors occurred.
 ---> System.FormatException: Invalid format.
   at ConsoleApp.A.X() in C:\\projects\\ConsoleApp\\A.cs:line 13
--- End of inner exception stack trace ---
 ---> (Inner Exception #1) System.NullReferenceException: Object reference not set.
   at ConsoleApp.B.Y() in C:\\projects\\ConsoleApp\\A.cs:line 21<---`;
  const parsed = parseTrace(trace);
  assert.equal(parsed.exceptions[0].children.length, 2);
  assert.equal(parsed.exceptions[0].children[0].header, 'System.FormatException');
  assert.equal(parsed.exceptions[0].children[1].header, 'System.NullReferenceException');
  assert.match(formatPlain(parsed), /ConsoleApp\.B\.Y\(\)/);
});

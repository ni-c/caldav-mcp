# Security policy

## Reporting a vulnerability

Please use [GitHub private vulnerability reporting](https://github.com/ni-c/caldav-mcp/security/advisories/new).
Do not open a public issue for an unpatched vulnerability, and do not include real
credentials, tokens, hostnames or private configuration in a report.

You can expect an initial response within a week. Fixed vulnerabilities are published
as a new release with a note in the CHANGELOG.

## Supported versions

Only the latest release and the current `main` branch receive security fixes.

## Trust model

The credentials this server holds are a calendar account. Anyone who obtains them can
read every appointment it contains — which for most people is a continuous record of
where they were, who they met and when they were not at home — and, unless
`CALDAV_READ_ONLY` is set, change or delete all of it. A calendar is also a _shared_
object more often than a mailbox is: an account frequently carries collections other
people own and have delegated. Prefer an app-specific password over the account
password where the provider offers one.

Treat every environment variable this server reads as a secret. The MCP client
process, and therefore the model driving it, sees every tool result — do not point
this server at a calendar whose contents you would not put in a model's context.
`CALDAV_CALENDARS` exists for exactly that: it names the collections this server may
touch, and everything else on the account stays invisible to it. It is enforced when
an id is decoded rather than at the edge of each tool, so there is no path from an id
to a URL that skips the check, and a listing reports how many collections it withheld
rather than quietly showing a shorter list.

Destructive operations **ask a person** through MCP elicitation: a dialog raised by
the server and shown by the client, which the model cannot answer on its behalf, and
which nothing proceeds without. Where the client cannot show one they fall back to a
server-generated token bound to the specific target — which proves the call was made
twice with the same arguments and nothing more, and the fallback text says so rather
than implying somebody approved. `ELICITATION=false` moves a capable client onto that
fallback deliberately; it does not remove the guard, and the server prints one line
at startup saying it is off.

## What this server cannot do

Three capabilities are absent by construction rather than disabled by a setting, and
each absence is doing security work:

**It never fetches an address somebody else chose.** An `ATTACH` property may carry a
URL, and this server reports that URL and does not retrieve it. No tool takes a URL,
so there is no way to make the process request one — which is why there is no
SSRF-guard module here at all, and why `openWorldHint` is `false` on every tool. The
only host it speaks to is the one in `CALDAV_URL`.

**It cannot create or delete a calendar.** There is no `MKCALENDAR` verb and no
collection-level `DELETE` in the code. The worst a defect in the addressing scheme
could reach is a single resource, not somebody's entire calendar. The integration
bootstrap creates its collections over the wire precisely because the server cannot,
so the suite never leans on a capability that is documented as missing.

**It does not send mail itself.** This process has no SMTP client and makes no
outbound request of any kind. A CalDAV server with implicit scheduling (RFC 6638)
does, on its behalf: answering an invitation with `respond_to_event` writes a
`PARTSTAT` and the server sends the reply, and the same server also mails attendees
when an event they are on is changed, deleted, or moved (which this server does as a
copy and a delete) by the account that organises it. `get_server_info` reports
whether the server advertises scheduling. That is also why `respond_to_event` asks first even though it is
not destructive: _irreversible is not the same as destructive_, and something leaving
the building on your behalf is worth a dialog regardless of what the annotation says.

The property holds for _this server_, not for the session it runs in. If the same
agent also has a web-fetch tool, a shell, or another MCP server that can post
somewhere, calendar content read through this server can be exfiltrated through that
other tool. Compose accordingly.

## Untrusted content

**A calendar is a mailbox with extra steps.** Anyone who can send an invitation can
put text into it, on many servers without the owner accepting anything, and a shared
or delegated collection is written by whoever it is shared with. So summaries,
descriptions, locations, attendee names, categories and calendar display names are
all treated as content a stranger wrote.

They are returned between markers carrying a per-call random nonce, with every line
inside prefixed by that nonce. Text written before the call cannot predict either, so
an event cannot close the block early and continue in the server's voice. A reminder
follows the block, because without one the last instruction-shaped sentence in the
model's context is the attacker's. Before that the text is normalised: zero-width and
directional-override characters are removed, and markdown image syntax — inline,
reference and shortcut style — is defused so a rendering client cannot be induced to
fetch a URL carrying data in its query string. That last one is the EchoLeak shape
([CVE-2025-32711](https://msrc.microsoft.com/update-guide/vulnerability/CVE-2025-32711),
CVSS 9.3), where a single crafted message nobody opened exfiltrated data during
ordinary background processing.

The injection patterns the server recognises are reported as a **signal**, never used
to drop an entry silently. A filter that appeared to work would be an argument for
trusting whatever got through, which is precisely the wrong conclusion: an attacker
who can iterate will find a phrasing the patterns do not match. Every pattern is
timed against tens of thousands of characters of its own trigger, because a pattern with an
unbounded run and no anchor is quadratic and this process is single-threaded with
stdio as its transport — a scan that takes a second on a real input takes the whole
server with it on a crafted one.

**A subscription is somebody else's calendar outright.** A subscribed feed —
holidays, a school, another family's calendar — is published by a third party, and
over plain HTTP by whoever sits on the path to it. Its entries are content like any
other, and three things more: every write tool refuses a subscription before it sends
anything or asks anybody, so nothing answers an invitation from a feed, writes to one,
or moves an entry out of one — text read from a feed can still be passed to a write
tool like any other text, which is why it is marked untrusted; a tool that is not
told which calendars to read leaves
subscriptions out, so "what is on this week" never reads a feed nobody named; and
`CALDAV_CALENDARS` keeps them out entirely, or names the ones to read by default, as
does a `CALDAV_URL` that points at one.
The feed's own address is never requested from the server, never fetched, and never
shown.

**Calendar names are content too**, and they reach the model through `list_calendars`
long before anyone reads an event. Each entry's name is cleaned like any other text, and its id is the collection's path, printed byte for byte — validated rather than cleaned, because it has to come back as `calendar_id` and match what discovery resolved.

Confirmation text never quotes a summary, a description or an attendee. That text is
read by a human and by a model, and putting attacker-chosen prose into it would hand
the attacker the last word at exactly the wrong moment.

**Be clear about what framing buys.** Measured across models, delimiting untrusted
content takes resistance to injection from roughly 61% to roughly 90% — a real
improvement, and nowhere near a guarantee, with the weakest models benefiting least.
Against an attacker who adapts to the defence, prompt-level measures fail. They are a
speed bump. The architecture above is the wall.

## What a call may cost

The transport bounds one request: thirty seconds, and a ceiling on every body. That
is not a bound on a call. A listing issues one request per calendar and a search one
per calendar per field, over every calendar the credentials can see when the caller
names none, and the principal's home sets, addresses and calendars are lists whose
length the server chooses. So a call has a budget of its own — thirty seconds checked
before each request, five thousand collected occurrences — and an answer that says
after how many of how many calendars it stopped. Discovery keeps eight home sets,
twenty addresses and 256 calendars, counts the rest and reports it through
`list_calendars`, and uses a collection a home set lists only if it sits under that
home set. An href longer than 8 KiB is refused before anything walks it, and every
function that walks a string the server or the caller chose is timed at its ceiling
in `test/linear-time.test.ts`.

Two things about a refused request. The status is decided before the body is read, so
a proxy answering `401` with a two-megabyte login page is reported as a `401`, and an
error body is read up to 64 KiB and cut there. And a `401` is repeated from memory
for ten seconds rather than sent to the server again: every request is a login, a
hosted provider locks an account after a handful of failed ones, and a model told
"authentication refused" retries a tool annotated cheap and read-only. The repeated
error says how old it is and what to check.

An ETag the server sent goes back out in `If-Match` on the next write, so it is held
to the RFC 9110 grammar first; one that is not an entity-tag is treated like a weak
one, which the write path refuses with a sentence.

## Addressing, and why ids are opaque

An id names a calendar path and a resource name, base64url-encoded. It never carries
an origin: the host is rebuilt from `CALDAV_URL` on every decode, so a forged id
cannot point this server at a different server.

Within that, the check that matters is on the **resolved** path rather than on the
input. Checking a resource name for a literal `/` is not the same check: the URL
parser normalises a percent-encoded dot segment and treats a backslash as a
separator, so `%2E%2E` walks up out of a collection and `%2e%2e\..\victim` lands in a
different one. Since the allowlist is enforced on the calendar path, that would have
let a forged id name a collection it was allowed to touch and then address a resource
in one it was not. Every join of a calendar URL and a resource name goes through one
function that asserts the resulting parent directory _is_ the calendar, which holds
against whatever encoding is tried next.

## XML and iCalendar parsing

Both formats are parsed from bytes a stranger wrote, and both have a well-known way
to go wrong.

The XML parser resolves no entities and refuses a `DOCTYPE` outright (the same
characters inside a CDATA section are text, and pass), so
billion-laughs expansion and `<!ENTITY … SYSTEM "file:///etc/passwd">` are not
defended against — they are not implemented. Because entities are therefore not
expanded by the parser, they are decoded where a text node becomes a value, and that
decode is where the interesting bug lives: `&#13;&#10;` in a `SUMMARY` would become a
real iCalendar line break and let
`SUMMARY:harmless&#13;&#10;ATTENDEE;PARTSTAT=ACCEPTED:mailto:…` forge a second
property. Numeric references to C0/C1, surrogates and out-of-range code points are
returned as their source text rather than as characters, and a test fires exactly
that payload.

The one genuinely free value this server writes into XML is the search string in a
`text-match`. It goes through an escaper, and a test asserts that
`]]></C:text-match><C:prop-filter …>` appears only as escaped character data.

`VTIMEZONE` definitions are not registered globally. ical.js keeps a process-wide
timezone service, so one hostile entry could redefine `Europe/Berlin` and shift every
time computed afterwards; for the instants this server reports, a known IANA zone
always beats a definition carried by a document, and the service is never written to.
ical.js still evaluates the document's own definition whenever it compares two times
in that zone, so a definition is held to the shape every real timezone rule has —
once a year, in one month — and anything else refuses the entry.

**ical.js has loops whose length a document chooses**, and one invitation used to be
enough to freeze or crash this single-threaded process with them: a rule whose parts
never match, an `INTERVAL` of fifteen digits, a period of a billion weeks, a YEARLY
rule searching up to the year 20000, a timezone rule stepping every second. Two
lines hold them. Before ical.js evaluates anything, a document is refused when it is
past limits no real calendar comes near — more than four rules or 10,000 extra or
excluded dates in one entry, more than 64 weekdays in a rule, more than 100 parameters on
a content line, counted the way ical.js reads them, a timezone rule of any other shape. Behind that, the
library's own primitives are bounded for the whole process: a rule step longer than
four hundred years and a duration or normalisation longer than ten thousand are
refused wherever they happen, rule work spends from a budget whether a series or a
timezone is being expanded, and a timezone that ran out of budget is refused at once
on its next use.

Those two lines were found loop by loop, and five rounds of review each found another.
The third line does not depend on finding them: evaluating stored entries runs under a
hard time limit that V8 enforces. The work is the callback of a script started with a
`timeout`; when the time is up, V8 terminates whatever is executing, whichever loop it
is in. A listing puts a batch of entries under one limit, gives the entry it stopped in
three seconds of its own, and skips that entry with a note if it runs over again;
after three such entries in a call, or twenty seconds of evaluation in all, it stops
evaluating and says how many it left out. A tool that reads or writes one entry gives
it three seconds too.

Recurrence is expanded in this process, never by asking the server to do it, and
carries three independent bounds: 5000 occurrences per call (the earliest are kept, and
the answer names the instant from which nothing is listed), a per-series iteration cap,
and five seconds of expansion per call, counted while expanding. `FREQ=SECONDLY` with no `UNTIL` is
legal iCalendar and generates millions of occurrences. A window wider than 366 days
is **refused** rather than silently shortened, because a truncated ten-year window
looks exactly like "no further appointments".

## Writing

A `PUT` replaces an entire resource, so every write is a read-modify-write over the
parsed tree rather than a rebuild from fields: fetch, parse, change only the named
properties, serialise, and send it back with `If-Match` carrying the ETag from that
same fetch. Unknown `X-` properties, alarms, attachments, attendees and parameters
this server has no concept of survive because they are never touched.

Never `If-Match: *` — that is the absence of the safeguard wearing its clothes. A
weak ETag cannot protect a write under RFC 9110 and is refused with a reason. On a
412 the write is **not retried**: a blind retry is precisely the lost update the ETag
exists to prevent. The resource is read once more and the answer says what the entry
is now, that nothing was written, and that the same call can be repeated.

`create_*` generates the UID and the resource name itself and sends `If-None-Match: *`,
so a caller never chooses a path — which removes traversal and accidental overwriting
in one move.

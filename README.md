# o27 link page

A single static page, `index.html`, that turns an https link into an
"Open in Obsidian" button for one note in the Obsidian vault `o27`.

Some apps show `obsidian://` links but ignore a tap on them, while they do
open https links. This page is the https step in between: the app opens the
page in the browser, and a tap on the button there hands the note to Obsidian.

## The link form

    https://<host>/#<X>

`<X>` is the percent-encoded note name, optionally followed by
`%23<encoded heading>` or `%23%5E<block id>`. For example:

    https://<host>/#%F0%9F%90%B5%20Example%20Note
    https://<host>/#Example%20Note%23Some%20Heading
    https://<host>/#Example%20Note%23%5Eabc12

Everything after `#` is the URL fragment. A browser does not send the
fragment to the host, so the host never sees which note is opened.

## Building a link from an existing obsidian:// link

Take everything after `file=` in the `obsidian://` link and put it after
`https://<host>/#`:

    obsidian://open?vault=o27&file=Example%20Note%23%5Eabc12
    https://<host>/#Example%20Note%23%5Eabc12

## What the page does

- Reads `location.hash`, decodes it once, and splits it at the first `#`
  into a note name and an optional heading or block (`^id`).
- Rejects the link, with a short message and no button, when the encoding
  is malformed, a raw `#` or a second `#` is present, the name is empty,
  longer than 300 characters, starts with `.`, or holds a control or
  invisible character or one of `* " \ / < > : | ? # ^ [ ]`; when a heading
  holds a control or invisible character or `[ ] | #`; or when a block id
  holds anything but letters, digits and `-`. The error message ends with
  "Go back to the app and ask for a new link."
- Builds the target only as
  `obsidian://open?vault=o27&file=<encoded name>`, optionally followed by
  `%23<encoded heading>` or `%23%5E<block id>`. The vault, the action and the
  parameters are fixed; nothing in the link can change them.
- Shows the note name as text and in the page title, and a large
  "Open in Obsidian" button with the line "If nothing happens, open this
  page in Safari." It does not redirect by itself; the tap is what opens
  Obsidian.
- Loads nothing from anywhere else, stores nothing, and sets no cookie. A
  Content-Security-Policy allows only its own inline script and style, by
  hash. If either is changed, its hash in the policy must be updated; the
  test checks that they match.

## Tests

Node 22 or later, no packages:

    node --test test/link.test.mjs

## Host

GitHub Pages, deployed from a branch, root folder, with HTTPS enforced. The
exact address is filled in here after publishing. The empty `.nojekyll`
file makes Pages serve the files as they are, without a Jekyll build.

## Version

0.1.1

# Chrome Web Store Listing Draft

Prepared for `0.1.0`. These fields have not been submitted. Use only after the release
checks pass and the maintainer approves submission.

## Listing Fields

| Field | Value |
| --- | --- |
| Name | Hold to 2x |
| Language | English |
| Suggested category | Entertainment, subject to the current dashboard's available categories |
| Homepage | `https://github.com/j824h/hold-to-2x` |
| Support | `https://github.com/j824h/hold-to-2x/issues` |
| Privacy policy | `https://github.com/j824h/hold-to-2x/blob/main/PRIVACY.md` |

The privacy URL will become usable only after the policy is pushed to GitHub. Open
all three URLs while signed out before using them in the dashboard.

### Short Description

Keep this synchronized with `chrome-extension/manifest.json`:

> Hold the left mouse button or Space for temporary 2x video playback. Release to restore. Currently supports TVING.

### Detailed Description

Hold for 2x. Release to return.

Hold to 2x adds a temporary playback-speed gesture to the TVING web player. Hold the
left mouse button on the video, or hold Space, for half a second to play at 2x. Release
to return to the speed and playing/paused state saved when the boost began.

- Short mouse clicks retain normal player behavior.
- A paused video plays during a hold and pauses again on release.
- A short Space press toggles play/pause on release.
- A top-center 2x badge shows when the boost is active, including in fullscreen.
- Player buttons, sliders, and text fields are excluded from hold gestures.

This release supports desktop Chrome on TVING only. Live video and picture-in-picture
are excluded. Other video sites are not supported yet.

Player state and mouse/keyboard events are processed locally to recognize holds and
restore playback. The extension has no analytics, persistent storage, or its own
network requests. Read the linked privacy policy for details.

You need your own authorized access to TVING. This extension does not provide content
access or downloading and is not affiliated with TVING.

Vibe-coded (AI-assisted). It works for me on my setup. The source is available under
the MIT license, and feedback is welcome through GitHub Issues.

## Privacy Practices Fields

### Single Purpose

Temporarily play the current TVING video at 2x while the user holds the mouse button
or Space, then restore the saved playback speed and playing/paused state on release.

### Site Access Justification

The content script runs only on `https://tving.com/*` and `https://www.tving.com/*`.
It needs local access to player elements, media state, and input events to recognize
the hold, avoid controls, change playback speed, and display the speed badge. No
additional extension API permissions are requested.

### Remote Code

Select **No, I am not using remote code**. The runtime is packaged `content.js`.
The optional developer reference test is not shipped or executed by the extension.

### Data Handling

Disclose **Website content** (player elements and playback state) and **User activity**
(mouse/keyboard event metadata). Describe them as temporary, on-device processing
for playback control, with no persistent records or transmission. Do not select an
unqualified "no user data handled" answer merely because processing is local.

The extension does not access authentication data, financial data, health data,
personal communications, account details, or browsing-history records. It does not
read form values or record keystrokes. It does not sell data, use it for advertising,
or use it for unrelated purposes. The maintainer must review and certify the actual
dashboard fields before submission.

Chrome requires local data handling to be disclosed too. See
[the User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)
and [privacy-field instructions](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy).

## Reviewer Test Instructions

Use the uploaded package in desktop Chrome with an authorized TVING account and an
on-demand video. The extension does not provide access to TVING content. If reviewer
access is required, arrange it privately through the dashboard's **Test instructions**
section; do not put credentials in this repository, the public listing, or a screenshot.

1. Start an on-demand video. Short-click the video and verify normal play/pause.
2. Hold the left mouse button on the video for at least half a second. Verify 2x
   playback and the top-center badge. Release and verify restoration with no extra
   play/pause toggle.
3. Select a non-2x speed such as 1.25x in the player's menu, then repeat the hold.
   Verify that release restores the selected speed.
4. Pause the video, then hold. Verify temporary playback at 2x and a paused video
   again after release.
5. Press Space briefly and verify play/pause. Hold Space and verify temporary 2x
   playback and restoration on release. Test with focus away from form fields and
   player buttons.
6. Click the player's play/pause or settings controls, then repeat a hold several
   times. Verify that neither ordinary controls nor later holds get stuck.
7. Enter fullscreen, repeat a hold, and verify that the badge remains visible and
   release restores playback.
8. Click or drag the progress and volume controls. Verify no unwanted boost. Focus
   a text field and verify Space does not invoke the extension.

These are tests to execute, not a claim that the latest live player has passed them.

## Artwork

Use conventional symbols and simple default-based layouts, not elaborate AI-generated
illustrations or overly specific tuning. The icon uses Bootstrap's unmodified
fast-forward symbol with a plain charcoal tile. No image model was used. Do not use a
service logo as the extension's identity. See [artwork sources](../assets/README.md).

| Asset | Requirement | Current status |
| --- | --- | --- |
| Extension icon | 128x128 PNG; additional 16/32/48 PNG sizes recommended | Prepared at all four sizes in `chrome-extension/icons/` |
| Small promotional image | 440x280 | Prepared at `assets/store/promo-small.png` |
| Screenshot | At least one, 1280x800 preferred or 640x400 | Pending fresh live-player capture |

For a square icon, keep its artwork within a 96x96 area of the 128x128 canvas, leaving
transparent padding. Start from a standard openly licensed asset and retain its source
and license. The Bootstrap notice is included in the release ZIP with the icons.
Inspect every size on light and dark backgrounds. Screenshots must show the actual
extension experience, not an invented player mockup.

See [Chrome's image requirements](https://developer.chrome.com/docs/webstore/images).

## Distribution And Submission

Start with one **Unlisted** item for the pilot; consider making that same item public
after feedback. Unlisted distribution still goes through policy review. Do not create
a duplicate beta item unless a separate testing channel is genuinely needed.

The maintainer handles account registration, payment, account security, test access,
and approval to submit. When approved for review, disable automatic publishing so
publication remains a separate decision. Check the dashboard's staged-publish deadline.

See [distribution options](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)
and [submission and deferred publishing](https://developer.chrome.com/docs/webstore/publish).

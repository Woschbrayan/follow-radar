# Follow Radar

Chrome extension by [Wosch Software](https://woschsoftware.com) that shows who does not follow you back on Instagram. One click reads your followers and the accounts you follow, compares them and lists everyone. The interface is in Brazilian Portuguese.

## Features

- Lists for following, not following back, followers, lost followers and protected accounts, with search and sorting.
- Lost followers: followers missing since the previous scan, each confirmed on Instagram.
- Unfollow one account, everyone who does not follow back, or everyone.
- Estimated chance of each account being fake, with the reasons. It is a heuristic over visible signals, not proof.
- Protected accounts are always skipped.
- CSV export.

Lists are stored only in the browser. There is no server, account or analytics.

## Install

1. Download `follow-radar.zip` from the latest release and unzip it, or run `npm install && npm run build` and use `dist/`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder.
4. Sign in to instagram.com, then click the Follow Radar icon. It opens as a modal on the Instagram page.

## How it works

| Path | Role |
|---|---|
| `src/core` | Scan, comparison, batch rules and response parsing. No browser APIs, fully unit tested. |
| `src/platform` | Instagram tab access, storage and timers. |
| `src/app` | React interface. |
| `src/background.ts` | Opens the modal on the Instagram page. |

The modal is an extension page in an iframe, isolated from Instagram's own code. Closing it only hides it, so work in progress continues. Requests run in the same tab with the session already open there. The extension never asks for or stores the password.

An account is only shown as not following back after Instagram confirms it for that account, by the relationship itself and by a search in the viewer's followers. Being absent from the followers list is not enough, because Instagram may cut or shuffle it; until then the account is shown as unconfirmed.

Safeguards for bulk actions:

- Every batch needs confirmation, and can be stopped at any time.
- "Not following back" is checked again on Instagram right before each action.
- The interval is 120 seconds by default and never below 30, with a limit of 100 accounts per day.
- The batch ends at the first refusal, verification request or account change.

## Limitations

- It uses the endpoints of Instagram's own website, which are undocumented and can change without notice.
- Instagram's terms restrict automated access, and it may limit accounts that perform many actions. Use it at your own risk and only on your own account.
- Instagram may return fewer accounts than the profile total. The analyzer warns when that happens and checks the accounts you follow one by one, which takes longer.

Follow Radar is not affiliated with Instagram or Meta.

## Development

```bash
npm install
npm run dev      # http://localhost:5173/analyzer.html with made-up accounts
npm test
npm run package  # follow-radar.zip
```

To release, update the version in `package.json` and `public/manifest.json`. Merging into `main` publishes a GitHub release with the zip file.

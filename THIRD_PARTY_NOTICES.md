# Third-Party Notices

This project incorporates and depends on third-party software and services.
They are licensed under their own terms, not under this project's LICENSE.
The summary below covers key components only; the authoritative license text
for each package is shipped inside its package (for example under
`node_modules/<package>/LICENSE`).

| Component | License | Notes |
| --- | --- | --- |
| Expo SDK (`expo`, `expo-*`) | MIT | https://github.com/expo/expo |
| React Native (`react-native`) | MIT | https://github.com/facebook/react-native |
| React (`react`, `react-dom`) | MIT | https://github.com/facebook/react |
| Supabase JS (`@supabase/supabase-js`) | MIT | Verified against the installed 2.x package metadata. https://github.com/supabase/supabase-js |
| LiveKit client (`livekit-client`) | Apache-2.0 | https://github.com/livekit/client-sdk-js |
| Zustand (`zustand`) | MIT | https://github.com/pmndrs/zustand |
| Ionicons (`@expo/vector-icons`) | MIT | Icon set by Ionic. https://github.com/ionic-team/ionicons |
| Space Mono font | SIL Open Font License 1.1 | Copyright 2016 The Space Mono Project Authors. Full text in `assets/fonts/OFL.txt`. |
| GIPHY API and GIF content | GIPHY API Terms of Service | GIF search/trending uses the GIPHY API. GIFs remain the property of GIPHY and their respective owners. Attribution is displayed in the GIF picker. https://giphy.com |

## GIPHY Attribution

The GIF picker (`components/ui/GifPickerModal.tsx`) displays the required
"Powered by GIPHY" attribution, linking to https://giphy.com. Keep this
attribution visible whenever GIPHY API data or GIPHY-hosted media is shown.

## Release Checklist

This list is a summary, not a complete audit. Before every release:

1. Run `npm ls --all` and confirm the dependency tree matches the shipped build.
2. Rerun a license audit (for example `npx license-checker --summary`) and
   review any licenses added or changed since this file was last updated.
3. Confirm Apache-2.0 and other notice-bearing dependencies retain their
   required notices in the distributed build.
4. Recheck GIPHY attribution and API terms if the GIF integration changes.

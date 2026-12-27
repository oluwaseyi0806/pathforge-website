// =====================================================================
//  PathForge website settings - THE ONLY FILE YOU NEED TO EDIT
//  Everything here is public (anyone can see it). Never put secret keys
//  here - secrets go in Vercel -> Settings -> Environment Variables.
// =====================================================================
window.PATHFORGE_CONFIG = {
  // Your WhatsApp number, international format, digits only, no "+".
  // Nigeria example: 0803 123 4567  ->  "2348031234567"
  whatsappNumber: "",

  // Cloudflare Turnstile SITE key (public). Guide part D.
  // Leave empty until you have it.
  turnstileSiteKey: "0x4AAAAAAFoWffxbChZcLBbH",

  // Naira per 1 US dollar. Only used on the Buy page if the live exchange rate
  // can't be loaded. Leave 0 to hide the estimate in that case.
  ngnPerUsd: 0,

  // Link to your demo video on YouTube (guide part G). Leave "" to hide.
  demoVideoUrl: "",

  // Screenshots of the app (guide part F). Put the image files in the
  // "screenshots" folder, then list them here, for example:
  //   { src: "screenshots/main-window.png", caption: "The main window" },
  screenshots: [
    { src: "screenshots/v51-main.webp", small: "screenshots/v51-main-800.webp", w: 1300, h: 857, caption: "Import an STL and see it in true 3D perspective, in G-code coordinates, with the stock and X0 Y0 Z0" },
    { src: "screenshots/v46-check.webp", small: "screenshots/v46-check-800.webp", w: 1200, h: 760, caption: "Every program is checked on a virtual block before you save it: two end mills and a drill, PASSED" },
    { src: "screenshots/v51-check.webp", small: "screenshots/v51-check-800.webp", w: 1200, h: 760, caption: "Play the toolpath move by move, then save only when the check says PASSED" },
    { src: "screenshots/v46-player.webp", small: "screenshots/v46-player-800.webp", w: 1200, h: 740, caption: "The G-code player: watch the material come off, line by line" },
    { src: "screenshots/v46-tool-library.webp", w: 900, h: 560, caption: "Tool library with feeds and speeds by material" },
  ],

  // SHOWCASE page: real parts cut with PathForge (only with the maker's permission).
  // Put photos in the "showcase" folder (WebP, about 1200 px wide), then add e.g.:
  //   { img: "showcase/bracket.webp", title: "Aluminium bracket", material: "6061 aluminium",
  //     machine: "Tormach 770", time: "21 min", by: "Name, City" },
  showcase: [],

  // VirusTotal: scan PathForgeCAM_Windows.zip at virustotal.com, then paste the report
  // link here (it starts with https://www.virustotal.com/). Leave "" to hide the link.
  virusTotalUrl: "",          // 5.0: scan the new zip at virustotal.com and paste the report link

  // FREE DOWNLOAD (see RELEASE_GUIDE.md in the software folder).
  // Set downloadReady to true once the zip is uploaded to the GitHub release,
  // and paste the code from PathForgeCAM_Windows.zip.sha256.txt.
  downloadReady: true,
  downloadUrl: "https://github.com/oluwaseyi0806/pathforge-website/releases/latest/download/PathForgeCAM_Windows.zip",
  downloadVersion: "5.0",
  // The installer (PathForgeCAM_Setup.exe). When installerUrl is set, the big button
  // downloads the installer and a small link offers the zip. Paste the code from
  // PathForgeCAM_Setup.exe.sha256.txt (only the long letters-and-numbers part).
  installerUrl: "",          // set to .../releases/latest/download/PathForgeCAM_Setup.exe once the installer is uploaded
  installerSizeMb: 0,
  installerSha256: "",
  downloadSizeMb: 68,         // e.g. 95 - shown on the button; 0 hides it
  downloadSha256: "FEC177B0F9C70F448C90EA7DF4D79A4FD32C70E7083C6737CBEBA5EFC18D0AD7",

  // Visitor statistics. Turn on in Vercel first (guide part H), then set true.
  vercelAnalytics: false
};

<div align="center">

# Jesse Chen's portfolio

Computer Science at Carnegie Mellon University<br/>
AI systems, mobile development, and full-stack engineering

[![Live site](https://img.shields.io/badge/Live_site-jc--965.com-00B894?style=for-the-badge&logoColor=white)](https://www.jc-965.com)
&nbsp;&nbsp;
[![LinkedIn](https://img.shields.io/badge/LinkedIn-jessec2-0A66C2?style=for-the-badge)](https://www.linkedin.com/in/jessec2/)
&nbsp;&nbsp;
[![GitHub](https://img.shields.io/badge/GitHub-Jc--965-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Jc-965)

<br />

<a href="https://www.jc-965.com"><img src="screenshots/hero.webp" alt="The opening screen: Jesse Chen's name and an arch over hills, drawn in amber ASCII characters" width="100%" /></a>

</div>

[jc-965.com](https://www.jc-965.com) is my personal portfolio. It presents my engineering experience and projects as interactive 3D scenes, and each project also has a case-study page for quick reading. I built it with React, TypeScript, Three.js, and Firebase.

**Contents:** [Features](#features) · [How it works](#how-it-works) · [Experience](#experience) · [Selected projects](#selected-projects) · [Credits](#credits)

## Features

<table width="100%">
  <tr>
    <td width="50%" valign="top"><img src="screenshots/journey.webp" alt="The Journey section with the ScottyLabs AI role and its 3D scene"/><br/><div align="center"><strong>Journey</strong><br/><sub>Seven roles, each with a 3D scene that opens into a scroll-driven walkthrough</sub></div></td>
    <td width="50%" valign="top"><img src="screenshots/projects.webp" alt="The ParkiWell chapter with a 3D phone in front of an ASCII background"/><br/><div align="center"><strong>Selected projects</strong><br/><sub>Four projects presented as scroll-driven 3D chapters</sub></div></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="screenshots/toolkit.webp" alt="The Toolkit terminal listing skills as a directory tree"/><br/><div align="center"><strong>Toolkit</strong><br/><sub>A terminal with tree, ls, grep, command history, and tab completion</sub></div></td>
    <td width="50%" valign="top"><img src="screenshots/constellation.webp" alt="The visitor constellation with a star for each visitor"/><br/><div align="center"><strong>Visitor constellation</strong><br/><sub>A star field shared by all visitors and synchronized in real time</sub></div></td>
  </tr>
</table>

Press `/`, ⌘K, or Ctrl K anywhere on the page to open a role, project, or section by name or technology.

### Sketchbook

<img src="screenshots/sketchbook.webp" alt="The sketchbook's Cedar Lake world with the sculpting tools open" width="100%" />

The sketchbook is a hidden 3D landscape with four worlds. Cedar Lake, Copper Bend, and Glacier Pass are generated from a random seed, and the fourth is a model of the Carnegie Mellon campus based on map and elevation data. To open the sketchbook, click the small pine in the hills beside the arch, run `ls -a` in the Toolkit terminal and open `.sketchbook/`, or enter the Konami code.

Press **M** to switch between its three modes:

| Mode | What you can do |
| -- | -- |
| Sculpt | Reshape the land with five brushes. Drag to sculpt and right-drag to turn the camera. You can undo strokes or turn on decay, which gradually restores the terrain. |
| Explore | Walk through the world in first person with WASD. Hold Shift to run, press Space to jump, and press F to whistle to the animals. |
| Ridgeline | Draw a row of peaks and hear it played as a clarinet melody, then walk from its highest peak. The melody is saved in your browser. This mode also works without WebGL. |

## How it works

| Area | Implementation |
| -- | -- |
| ASCII hero | A WebGL2 ray-marching renderer evaluates the scene at character resolution and draws it from a glyph atlas. The name is a signed-distance shape within the scene, and the pointer pans the view and displaces nearby glyphs. Rendering stops once the scene settles. |
| Ending | The footer returns to the hero's scene past the arch, drawn by the same shaders. Scrolling into it raises the sun. |
| Role and project scenes | Each role and project has a scroll-driven Three.js scene with its own URL, such as `/parkiwell` or `/cmumaps`. The page shows a static version when WebGL is unavailable or the visitor prefers reduced motion. |
| Background | The node network and grid render in a web worker through OffscreenCanvas and respond to the pointer and device tilt. The renderer lowers its resolution, frame rate, and grid detail on phones and low-power devices. |
| Sketchbook | The terrain is generated in a web worker and rendered with Three.js and React Three Fiber, with a hand-drawn post-processing pass. |
| Visitor constellation | Firebase Realtime Database synchronizes the stars between visitors. Database rules let a browser move only its own star. Rate-limited server functions handle star creation, messages, moderation, and merging. |

## Experience

<table width="100%">
  <tr>
    <th align="left" width="28%">Experience</th>
    <th align="center" width="20%">Stack</th>
    <th align="left" width="52%">Summary</th>
  </tr>
  <tr>
    <td valign="middle"><strong>ScottyLabs AI</strong><br/><sub>Head of Agent Engineering · Apr 2026 to Present</sub></td>
    <td align="center" valign="middle"><img title="Python · FastAPI · React · TypeScript · PostgreSQL" alt="Python, FastAPI, React, TypeScript, PostgreSQL" height="28" src="https://skillicons.dev/icons?i=py,fastapi,react,ts,postgresql" />&nbsp;<img title="LangGraph" alt="LangGraph" height="28" width="28" src="https://cdn.simpleicons.org/langchain/00A67E" /></td>
    <td valign="middle">Lead 25 engineers as architect and principal author of Bark, Carnegie Mellon's campus AI assistant. Designed its LangGraph agent with dynamic MCP tool selection, reducing input token usage by 44%, and developed its deterministic streaming guard and persistent memory.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>Blue Shield of California</strong><br/><sub>Software Engineer Intern · Jun 2026 to Aug 2026</sub></td>
    <td align="center" valign="middle"><img title="Android · Kotlin · Security" alt="Android, Kotlin, Security" height="28" src="https://skillicons.dev/icons?i=androidstudio,kotlin" /></td>
    <td valign="middle">Developed an automated request-replay engine to test service-token validation across 220+ API endpoints, identifying authentication flaws in a member-facing Android app with 500K+ users. Redesigned and shipped the billing and payment workflows and resolved 12 crash and data-integrity risks.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>Sorcea Labs</strong><br/><sub>Software Engineer Intern · Jan 2026 to May 2026</sub></td>
    <td align="center" valign="middle"><img title="Flutter · Dart" alt="Flutter, Dart" height="28" src="https://skillicons.dev/icons?i=flutter,dart" /></td>
    <td valign="middle">Developed and redesigned 12 core screens across six production releases of a Flutter skincare app serving 10K+ users. Implemented debounced search across 80K+ products and CIELAB-based shade matching, and reduced homepage load time by about 75%.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>CMUMaps</strong><br/><sub>Data &amp; Software Engineer · Sep 2025 to Apr 2026</sub></td>
    <td align="center" valign="middle"><img title="Python · AWS" alt="Python, AWS" height="28" src="https://skillicons.dev/icons?i=py,aws" />&nbsp;<img title="OpenStreetMap" alt="OpenStreetMap" height="28" width="28" src="https://cdn.simpleicons.org/openstreetmap/7EBC6F" />&nbsp;<img title="ArcGIS" alt="ArcGIS" height="28" width="28" src="https://cdn.simpleicons.org/arcgis/2C7AC3" /></td>
    <td valign="middle">Developed a Python geospatial ETL pipeline for CMUMaps, Carnegie Mellon's campus navigation platform with 12K+ users. The pipeline processes 15K+ OpenStreetMap nodes and ArcGIS facility records into building footprints, floor counts, and entrance coordinates for 74 campus buildings.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>Game Creation Society</strong><br/><sub>Core Developer · Sep 2025 to Dec 2025</sub></td>
    <td align="center" valign="middle"><img title="Unreal Engine 5" alt="Unreal Engine 5" height="28" src="https://skillicons.dev/icons?i=unreal" /></td>
    <td valign="middle">Developed grappling, tethering, and combat mechanics for a local multiplayer game in Unreal Engine 5. Implemented the systems in Blueprints and integrated them with physics simulation, collision detection, and match-state management.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>Coding Minds Academy</strong><br/><sub>Instructor · Jun 2025 to Feb 2026</sub></td>
    <td align="center" valign="middle"><img title="Python · C++ · JavaScript" alt="Python, C++, JavaScript" height="28" src="https://skillicons.dev/icons?i=py,cpp,js" /></td>
    <td valign="middle">Designed and taught project-based programming lessons in Python, C++, and JavaScript, with an emphasis on algorithms and competitive problem-solving.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>SoftCom Lab, Cal Poly Pomona</strong><br/><sub>Machine Learning Research Intern · Jun 2023 to Aug 2024</sub></td>
    <td align="center" valign="middle"><img title="Python · OpenCV" alt="Python, OpenCV" height="28" src="https://skillicons.dev/icons?i=py,opencv" />&nbsp;<img title="NumPy" alt="NumPy" height="28" width="28" src="https://cdn.simpleicons.org/numpy/4DABCF" /></td>
    <td valign="middle">Developed a computer vision model that assesses exercise form for people with Parkinson's disease, achieving 95.4% mean accuracy in controlled video trials. First-authored a peer-reviewed paper on a mobile Parkinson's care platform (CS &amp; IT-CSCP 2024).</td>
  </tr>
</table>

## Selected projects

<table width="100%">
  <tr>
    <th align="left" width="24%">Project</th>
    <th align="center" width="20%">Tech stack</th>
    <th align="left" width="56%">Description</th>
  </tr>
  <tr>
    <td valign="middle"><strong>ParkiWell</strong></td>
    <td align="center" valign="middle"><img title="Flutter · Dart · Python · Supabase · PostgreSQL" alt="Flutter, Dart, Python, Supabase, PostgreSQL" height="28" src="https://skillicons.dev/icons?i=flutter,dart,py,supabase,postgresql" /></td>
    <td valign="middle">A mobile health application for people with Parkinson's disease. ParkiWell combines symptom tracking, medication reminders, and guided speech and movement exercises in an offline-first Flutter application. Its interface is designed for people experiencing tremor and slowed movement.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>Agoriai</strong></td>
    <td align="center" valign="middle"><img title="React · TypeScript · D3 · PostgreSQL" alt="React, TypeScript, D3, PostgreSQL" height="28" src="https://skillicons.dev/icons?i=react,ts,d3,postgresql" /></td>
    <td valign="middle">A student career network with user-controlled identity visibility. Students share interview experiences, discuss internships, and look up companies under generated aliases, choosing how much of their identity to disclose. Built in 36 hours at TartanHacks 2026, with contributions to full-stack development and product design.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>Tarocchi</strong></td>
    <td align="center" valign="middle"><img title="React · Vite · TypeScript · Tailwind CSS · Express" alt="React, Vite, TypeScript, Tailwind CSS, Express" height="28" src="https://skillicons.dev/icons?i=react,vite,ts,tailwind,express" /></td>
    <td valign="middle">An interactive tarot game with branching scenes and AI-generated readings. Players choose a spread, ask a question, and move through illustrated scenes before the cards are read. Developed frontend features and interactive visual elements on a three-person team at HackCMU 2025.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>MyCommunity</strong></td>
    <td align="center" valign="middle"><img title="Java · Android · Firebase" alt="Java, Android, Firebase" height="28" src="https://skillicons.dev/icons?i=java,androidstudio,firebase" /></td>
    <td valign="middle">An Android prototype for finding Scout troops and planning community service projects. The application provides a troop map, service organization listings, troop profiles, and a news feed. Designed and developed independently in Java.</td>
  </tr>
</table>

## Outside the code

<table width="100%">
  <tr>
    <th align="left" width="28%">Area</th>
    <th align="left" width="24%">Role</th>
    <th align="left" width="48%">Summary</th>
  </tr>
  <tr>
    <td valign="middle"><strong>Boy Scouts of America</strong></td>
    <td valign="middle">Eagle Scout</td>
    <td valign="middle">Led a 200+ hour service project to build wooden signs and a large outdoor banner for a local elementary school. Coordinated 15 volunteers and managed project logistics.</td>
  </tr>
  <tr>
    <td valign="middle"><strong>Music performance</strong></td>
    <td valign="middle">Clarinetist</td>
    <td valign="middle">Perform with Carnegie Mellon's All-University Orchestra. Selected for the California All-State Honor Band and performed as a soloist in high school. Also performed with the Pasadena Symphony and Pops.</td>
  </tr>
</table>

## Credits

- The eight clarinet notes in [clarinet.mp3](public/sounds/clarinet.mp3) are trimmed, normalized mono excerpts from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e/Woodwinds/Clarinet/susLong) (CC0).
- The tarot card art in the Tarocchi chapter is from Sarah Seekins's PixelTarot deck (cheepixel.art).
- The CMUMaps campus model and the sketchbook's Carnegie Mellon world use map data © OpenStreetMap contributors. The Carnegie Mellon world's ground elevation is from the USGS 3DEP dataset.
- The sketchbook fonts are Alegreya and Caveat, licensed under the SIL Open Font License 1.1. The license files are in [public/fonts/sketchbook](public/fonts/sketchbook).
- The site and chapter typefaces (Space Grotesk, JetBrains Mono, IBM Plex Mono, IBM Plex Sans, Fraunces, Manrope, Alegreya, Jacquard 24, Pixelify Sans, Big Shoulders Stencil, Bitter, and Overpass Mono) are licensed under the SIL Open Font License 1.1. The license files are beside the fonts in [public/fonts](public/fonts).
- The brand marks in the Toolkit are from Simple Icons (CC0 1.0).

© Jesse Chen. The source code is public for reference.

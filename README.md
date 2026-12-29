<div align="center">

<h1>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=34&duration=1&pause=100000&color=E6EDF3&center=true&vCenter=true&repeat=false&width=620&height=56&lines=Personal+Portfolio" alt="Personal Portfolio" />
</h1>

Jesse Chen · Computer Science at Carnegie Mellon University

<img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=600&size=20&pause=1200&color=00B894&center=true&vCenter=true&width=720&lines=AI+systems%2C+mobile+development%2C+and+full-stack+engineering" alt="AI systems, mobile development, and full-stack engineering" />

[![Live Site](https://img.shields.io/badge/Live_Site-Jc--965.com-00B894?style=for-the-badge&logoColor=white)](https://Jc-965.com)
&nbsp;&nbsp;
[![GitHub](https://img.shields.io/badge/GitHub-Jc--965-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Jc-965)
&nbsp;&nbsp;
[![LinkedIn](https://img.shields.io/badge/LinkedIn-jessec2-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/jessec2/)

<br />

<img src="screenshots/hero.png" alt="The portfolio's ASCII hero" width="100%" />

</div>

Personal portfolio of Jesse Chen, a computer science student at Carnegie Mellon University. Built with React, TypeScript, and Three.js, the site presents engineering experience and projects through interactive 3D visualizations, alongside conventional project case studies. The live site is at [jc-965.com](https://www.jc-965.com/).

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=400&height=44&lines=Interactive+features" alt="Interactive features" />
</h2>

<table width="100%">
  <tr>
    <td width="50%" valign="top"><img src="screenshots/journey.png" alt="Journey section"/><br/><div align="center"><strong>Journey</strong><br/><sub>Seven roles, each with a 3D scene that opens into a scroll-driven walkthrough</sub></div></td>
    <td width="50%" valign="top"><img src="screenshots/projects.png" alt="Selected projects"/><br/><div align="center"><strong>Selected projects</strong><br/><sub>Four projects presented as scroll-driven 3D chapters</sub></div></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="screenshots/toolkit.png" alt="Toolkit terminal"/><br/><div align="center"><strong>Toolkit</strong><br/><sub>A terminal with tree, ls, grep, command history, and tab completion</sub></div></td>
    <td width="50%" valign="top"><img src="screenshots/constellation.png" alt="Visitor constellation"/><br/><div align="center"><strong>Visitor constellation</strong><br/><sub>A star field shared by all visitors and synchronized in real time</sub></div></td>
  </tr>
</table>

<h3>Sketchbook</h3>

The sketchbook is a separate 3D terrain scene. To open it, click the small pine in the ASCII hills beside the arch, run `ls -a` in the Toolkit terminal and open `.sketchbook/`, or enter the Konami code. The opening animation can be skipped. On a first visit the sketchbook asks whether to enable nature sounds and music, and two buttons at the top change that setting later. Press **M** to switch between its three modes.

| Mode | What it does |
| -- | -- |
| Sculpt | Reshapes the valley with five brushes. Drag to sculpt and right-drag to turn the camera. Brush size and strength are adjustable, strokes can be undone and redone, and an optional decay setting gradually restores the terrain. Terrain edits last for the visit. |
| Explore | Walks the terrain in first person. Choose a point on the contour map or walk with WASD. Hold Shift to run, press Space to jump, and press F to whistle. The animals react when they hear it. Click the scene to control the camera with the mouse, and press Esc to release the cursor. On touchscreens, hold the walk button and drag to steer. |
| Ridgeline | Turns a row of peaks into a clarinet melody. Drag across the skyline, or focus a note and use the arrow keys. Open Rhythm to pick a pattern, or click a beat for the next note length and right-click for the previous one. Play the melody, then walk from its highest peak. The melody is saved in local storage until you press Reset, and Photo in either 3D mode saves a postcard that includes it. Ridgeline also works without WebGL. |

<div align="center">

<img src="screenshots/sketchbook.png" alt="Sketchbook terrain" width="100%" />

</div>

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=440&height=44&lines=Technical+architecture" alt="Technical architecture" />
</h2>

| Area | Implementation |
| -- | -- |
| ASCII hero | A WebGL2 ray-marching renderer evaluates the scene at character resolution and draws it from a glyph atlas. The name is a signed-distance shape within the scene, and the pointer pans the scene and displaces nearby glyphs. Rendering stops after the scene settles to reduce unnecessary GPU usage. |
| Background | The node network and grid render in a web worker through OffscreenCanvas and respond to the pointer and device tilt. On low-power and mobile devices the renderer lowers its pixel ratio, frame rate, and grid detail. |
| Role and project scenes | Each role and project has a scroll-driven Three.js scene with its own URL, such as `/parkiwell` or `/cmumaps`. A static version is shown when WebGL is unavailable or reduced motion is requested. |
| Toolkit terminal | A small shell (`help`, `tree`, `ls`, `grep`, `whoami`) with command history and tab completion. |
| Sketchbook | A procedural terrain scene built with Three.js and React Three Fiber, with sculpting tools and a hand-drawn post-processing pass. |
| Ending | The footer returns to the hero's scene past the arch, drawn by the same shaders. Scrolling into it raises the sun, and it paints only while the scroll or the pointer moves. |
| Search | Press `/` or ⌘K for a prompt that opens any role, project, or section by name or technology. |
| Visitor constellation | Firebase Realtime Database synchronizes stars across visitors. Browsers read the stars and can move only their own. Rate-limited server functions handle star creation, messages, moderation, and merging. |
| Scrolling and loading | Lenis provides inertial scrolling. The Journey, Projects, and Constellation sections are code-split and load as the visitor approaches them. |
| Case studies | `scripts/generate-project-pages.mjs` generates the static case-study pages, the sitemap, and the no-JavaScript summary in `index.html` from `src/content/portfolio.json`. |

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=260&height=44&lines=Experience" alt="Experience" />
</h2>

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
    <td align="center" valign="middle"><img title="Python · OpenCV · NumPy" alt="Python, OpenCV, NumPy" height="28" src="https://skillicons.dev/icons?i=py,opencv,numpy" /></td>
    <td valign="middle">Developed a computer vision model that assesses exercise form for people with Parkinson's disease, achieving 95.4% mean accuracy in controlled video trials. First-authored a peer-reviewed paper on a mobile Parkinson's care platform (CS &amp; IT-CSCP 2024).</td>
  </tr>
</table>

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=340&height=44&lines=Selected+projects" alt="Selected projects" />
</h2>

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

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=340&height=44&lines=Outside+the+code" alt="Outside the code" />
</h2>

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

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=340&height=44&lines=Repository+scope" alt="Repository scope" />
</h2>

This repository contains the source code for my personal portfolio and is publicly available for reference. It is maintained as a personal project and is not intended for collaborative development.

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=320&height=44&lines=Asset+credits" alt="Asset credits" />
</h2>

- The eight clarinet notes in [clarinet.mp3](public/sounds/clarinet.mp3) are trimmed, normalized mono excerpts from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e/Woodwinds/Clarinet/susLong) (CC0).
- The tarot card art in the Tarocchi chapter is from Sarah Seekins's PixelTarot deck (cheepixel.art).
- The CMUMaps campus model and the sketchbook's Carnegie Mellon world use map data © OpenStreetMap contributors. The Carnegie Mellon world's ground elevation is from the USGS 3DEP dataset.
- The sketchbook fonts are Alegreya and Caveat, licensed under the SIL Open Font License 1.1. The license files are in [public/fonts/sketchbook](public/fonts/sketchbook).
- The site and chapter typefaces (Space Grotesk, JetBrains Mono, IBM Plex Mono, IBM Plex Sans, Fraunces, Manrope, Alegreya, Jacquard 24, Pixelify Sans, Big Shoulders Stencil, Bitter, and Overpass Mono) are licensed under the SIL Open Font License 1.1. The license files are beside the fonts in [public/fonts](public/fonts).
- The brand marks in the Toolkit are from Simple Icons (CC0 1.0).

<h2>
  <img src="https://readme-typing-svg.demolab.com/?font=Space+Grotesk&weight=700&size=26&duration=1&pause=100000&color=E6EDF3&vCenter=true&repeat=false&width=260&height=44&lines=Built+with" alt="Built with" />
</h2>

<div align="center">

![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)
&nbsp;
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
&nbsp;
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
&nbsp;
![Three.js](https://img.shields.io/badge/Three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)

![GSAP](https://img.shields.io/badge/GSAP-88CE02?style=flat-square&logo=greensock&logoColor=white)
&nbsp;
![Framer Motion](https://img.shields.io/badge/Framer_Motion-0055FF?style=flat-square&logo=framer&logoColor=white)
&nbsp;
![Firebase](https://img.shields.io/badge/Firebase-DD2C00?style=flat-square&logo=firebase&logoColor=white)
&nbsp;
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat-square&logo=vercel&logoColor=white)

<sub>© Jesse Chen · Personal portfolio · source shared for reference</sub>

</div>

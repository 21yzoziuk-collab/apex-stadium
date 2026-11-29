# Apex Stadium Online

One small Node.js program that serves the game as a website AND connects your friends to each other.
No packages to install. Needs Node.js 16 or newer.

## Try it on your own computer first
1. Install Node.js from nodejs.org.
2. In this folder run:  `node server.js`
3. Open http://localhost:3000 in two browser tabs.
4. In both tabs type a name and the same room code, press "Join friends room".
5. The first player in the room is the host and presses START.

Friends on the same Wi-Fi can join with http://YOUR-COMPUTER-IP:3000

## Put it online so friends anywhere can join
Any host that runs Node.js web services and supports WebSockets works. Example with Render (check their current free plan):
1. Put this folder in a GitHub repository (server.js, package.json, public/index.html).
2. On render.com choose New > Web Service and connect the repository.
3. Runtime: Node. Build command: leave empty (or `npm install`). Start command: `npm start`.
4. When it finishes, Render gives you a web address like https://apex-stadium.onrender.com
5. Send that address to your friends. Everyone opens it, uses the same room code, and the host presses START.

Notes
- Free plans often put the server to sleep when nobody uses it. The first visit can take up to a minute to wake it.
- Up to 12 players per room. Rooms are created by typing a code. Anyone who knows the code can join it.
- /health returns "ok" if you want to check the server is running.
- The game file is public/index.html. It also works inside claude.ai, where it uses claude.ai's own rooms instead.

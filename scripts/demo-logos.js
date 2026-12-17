// Logos for the demo's made-up companies, drawn for it: [background, shapes on a 32 by 32 square].

const DRAWINGS = {
  'Kadijk': ['#12355b', '<path d="M8 7h4.6v18H8z" fill="#fff"/><path d="m14 16 7-9h5.4l-7 9 7 9H21z" fill="#ff8a4c"/>'],
  'Fennelly Health': ['#0e7c66', '<path d="M16 25.5C8.4 25.5 7 17.5 7 8.5c7.6 0 9 5.5 9 9.5 0-4 1.4-9.5 9-9.5 0 9-1.4 17-9 17z" fill="#fff"/>'],
  'Pelham Energy': ['#15171a', '<path d="M10 6.5h8a6.9 6.9 0 0 1 0 13.8h-3.4v5.2H10zm4.6 4.2v5.4H18a2.7 2.7 0 0 0 0-5.4z" fill="#fff" fill-rule="evenodd"/>'],
  'Okafor Pay': ['#ffc629', '<circle cx="12.3" cy="16" r="6.6" fill="#17130a"/><circle cx="20" cy="16" r="5.4" fill="none" stroke="#17130a" stroke-width="2.6"/>'],
  'Baumgart': ['#1f5138', '<path d="m16 5 6.5 8.5h-3l5 6.5h-6.2v6h-4.6v-6H7.5l5-6.5h-3z" fill="#cfe9b4"/>'],
  'Halvorsen Energi': ['#dfeaf6', '<path d="m3.5 22.5 8-12 5 6.5 3.5-4.5 8.5 10z" fill="#1b5aa6"/>'],
  'Davisville Robotics': ['#c8102e', '<path d="M9 7h7a9 9 0 0 1 0 18H9zm4.8 4.7v8.6H16a4.3 4.3 0 0 0 0-8.6z" fill="#fff" fill-rule="evenodd"/>'],
  'Tanabe Robotics': ['#f3efe9', '<circle cx="16" cy="16" r="9" fill="#d3233b"/><path d="M5 15h22v2.2H5z" fill="#f3efe9"/>'],
  'Moreau Santé': ['#6d2450', '<path d="M7.5 24.5V13.2a4.2 4.2 0 0 1 8.5 0v11.3m0-11.3a4.2 4.2 0 0 1 8.5 0v11.3" fill="none" stroke="#f7d3e6" stroke-width="3.4"/>'],
  'Kallang Pay': ['#0093a0', '<path d="M5 12c3.7 0 3.7 2.6 7.3 2.6S16 12 19.7 12s3.6 2.6 7.3 2.6M5 18.5c3.7 0 3.7 2.6 7.3 2.6s3.7-2.6 7.4-2.6 3.6 2.6 7.3 2.6" fill="none" stroke="#fff" stroke-width="2.7"/>'],
  'Kowalska Studio': ['#c9b6f2', '<path d="M8 8h6v16H8z" fill="#2a1a52"/><path d="M24 8a8 8 0 0 1-8 8V8zM16 16a8 8 0 0 1 8 8h-8z" fill="#2a1a52"/>'],
  'Sandoval': ['#d4552b', '<path d="M7 20a9 9 0 0 1 18 0z" fill="#fff"/><path d="M6 23h20v2H6z" fill="#fff"/>'],
  'Ferreira Energia': ['#123a2d', '<path d="M18 5 8.5 18H15l-2 9L23.5 13.5H17z" fill="#f2dd45"/>'],
  'Gramercy Data': ['#23262d', '<g fill="#8f97a6"><circle cx="9.5" cy="9.5" r="2.4"/><circle cx="16" cy="9.5" r="2.4"/><circle cx="22.5" cy="9.5" r="2.4"/><circle cx="9.5" cy="16" r="2.4"/><circle cx="22.5" cy="16" r="2.4"/><circle cx="9.5" cy="22.5" r="2.4"/><circle cx="16" cy="22.5" r="2.4"/></g><circle cx="16" cy="16" r="2.4" fill="#fff"/><circle cx="22.5" cy="22.5" r="2.4" fill="#5ee0b0"/>'],
  'Noe Labs': ['#3f9ee8', '<path d="M9 24V14a7 7 0 0 1 14 0v10" fill="none" stroke="#fff" stroke-width="4.6"/>'],
  'Marrick Audio': ['#5327d8', '<path d="M7 13h3v6H7zm5-4h3v14h-3zm5 2.5h3v9h-3zm5 2.5h3v4h-3z" fill="#fff"/>'],
  'Karanja Logistics': ['#f0dfc0', '<path d="m16 6 9 5v10l-9 5-9-5V11z" fill="#9a4a18"/><path d="m16 16 9-5v10l-9 5z" fill="#c46c2e"/><path d="m16 6 9 5-9 5-9-5z" fill="#e39a55"/>'],
  'Østergaard': ['#dc3237', '<circle cx="16" cy="16" r="6.8" fill="none" stroke="#fff" stroke-width="3.4"/><path d="m9 25 14-18" stroke="#fff" stroke-width="3"/>'],
  'Poblenou Games': ['#f0417f', '<path d="M8 13h4V9h4v4h4v4h-4v4h-4v-4H8z" fill="#fff"/><circle cx="23" cy="20.5" r="2.6" fill="#fff"/>'],
  'Alfama Travel': ['#1c4fc4', '<path d="M6 6h10a10 10 0 0 1-10 10zM26 6v10A10 10 0 0 1 16 6zM6 26V16a10 10 0 0 1 10 10zM26 26H16a10 10 0 0 1 10-10z" fill="#e7eefc"/>'],
  'Brunner': ['#39485a', '<path d="M8 8.5h16v3.6H8zm0 5.7h11v3.6H8zm0 5.7h16v3.6H8z" fill="#fff"/>'],
  'Kits Outdoor': ['#0f5a4a', '<path d="m4 24 8.5-13L21 24z" fill="#fff"/><path d="m15 24 6-9 7 9z" fill="#8fd0b8"/>'],
  'Kalamaja ID': ['#0a57e6', '<path d="M16 7a5 5 0 0 1 2.8 9.1L21 25H11l2.2-8.9A5 5 0 0 1 16 7z" fill="#fff"/>'],
  'Novák Systems': ['#f2d40c', '<path d="M8 25V7h4.8l6.6 10.6V7H24v18h-4.7L12.6 14.3V25z" fill="#16150c"/>'],
};

/** Company name → its logo as an SVG document. */
export const LOGOS = Object.entries(DRAWINGS).map(([company, [background, shapes]]) => ({
  company,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="${background}"/>${shapes}</svg>`,
}));

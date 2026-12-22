import { FileText, Folder, Hash, Link2 } from "lucide-react";

/** The open book is the central node in a small knowledge graph. */
export function LoginIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 480 188"
      className="w-[30rem] max-h-[30dvh] max-w-full text-kh-focus [@media(max-height:559px)]:hidden"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="8" cy="8" r="1" fill="currentColor" />
        </pattern>
        <radialGradient id="fade">
          <stop offset="30%" stopColor="white" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="field">
          <rect width="480" height="188" fill="url(#fade)" />
        </mask>
      </defs>
      <rect width="480" height="188" fill="url(#dots)" opacity=".28" mask="url(#field)" />

      <g fill="none" stroke="currentColor" strokeWidth="1.5" opacity=".45">
        <path d="M76 121Q115 92 180 110M310 105Q347 86 411 112" />
        <path d="M111 43Q149 43 192 92M294 89Q313 40 369 37" strokeDasharray="3 5" />
        <path d="M28 74 76 121 126 151M411 112 454 70M411 112 364 157" opacity=".5" />
      </g>
      <g fill="currentColor">
        <circle cx="28" cy="74" r="3" opacity=".45" />
        <circle cx="126" cy="151" r="3.5" opacity=".6" />
        <circle cx="454" cy="70" r="3.5" opacity=".5" />
        <circle cx="364" cy="157" r="3" opacity=".6" />
        <circle cx="131" cy="102" r="4" />
        <circle cx="360" cy="99" r="4" />
        <path d="M190 26q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M283 11q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7" />
      </g>
      <g className="fill-kh-bg stroke-kh-highlight" strokeWidth="2">
        <circle cx="76" cy="121" r="20" />
        <circle cx="111" cy="43" r="23" />
        <circle cx="369" cy="37" r="20" />
        <circle cx="411" cy="112" r="23" />
      </g>
      <Hash x="66" y="111" size="20" />
      <FileText x="99" y="31" size="24" transform="rotate(-12 111 43)" />
      <Link2 x="358" y="26" size="22" transform="rotate(-35 369 37)" />
      <Folder x="399" y="100" size="24" transform="rotate(10 411 112)" />

      <g stroke="currentColor" strokeWidth="2">
        <path fill="currentColor" d="M161 71Q161 67 165 67H315Q319 67 319 71V153Q319 157 315 157H252Q240 165 228 157H165Q161 157 161 153Z" />
        <path className="fill-kh-highlight" d="M167 62Q208 53 240 73Q272 53 313 62V150Q267 145 240 156Q213 145 167 150Z" />
        <path className="fill-kh-bg" d="M173 51Q211 43 240 67Q269 43 307 51V141Q269 133 240 156Q211 133 173 141Z" />
        <path className="fill-kh-bg-selected" stroke="none" d="M228 60 240 68 252 60V147L240 155 228 147Z" />
        <path d="M240 68V155" />
        <path fill="currentColor" d="M267 142V174L275 167 283 172V140Z" />
        <g fill="none" opacity=".4">
          <path d="M186 83Q203 82 220 90M186 94Q203 93 220 101M186 105Q196 104 207 107" />
          <path d="M260 94Q277 86 294 87M260 105Q277 97 294 98M260 116Q269 112 278 110" />
        </g>
        <path d="M186 71Q197 70 206 73" strokeWidth="4" />
        <path d="M260 80Q269 76 277 75" strokeWidth="4" />
      </g>
    </svg>
  );
}

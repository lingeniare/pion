import { foregroundAnsi, isAppleTerminalSession, rgbColor } from "@earendil-works/pi-tui";
import { theme } from "../theme/theme.ts";

const CORAL = rgbColor(228, 138, 122);
const BLUE = rgbColor(79, 142, 179);
const YELLOW = rgbColor(234, 182, 93);
const RESET = "\x1b[0m";

/** The two-line PION logo uses half blocks. */
export function piLogoLines(): [string, string] {
	const mode = theme.getColorMode();
	const blue = foregroundAnsi(BLUE, mode);
	const coral = foregroundAnsi(CORAL, mode);
	const top = `${blue}█${coral}▀▀▄ ${blue}▀█▀ ${coral}▄▀▀▄ ${blue}█▄ █${RESET}`;
	const bottom = `${blue}█${coral}▀▀  ${blue}▄█▄ ${coral}▀▄▄▀ ${blue}█ ▀█${RESET}`;
	return [top, bottom];
}

/**
 * Whether the terminal renders the half-block logo correctly. Apple Terminal draws gaps between rows and
 * misaligns the half blocks, so it gets the text wordmark instead.
 */
export function supportsPiLogo(): boolean {
	return !isAppleTerminalSession();
}

/** Text fallback for the logo: "PION" in coral and yellow. */
export function piWordmark(): string {
	const mode = theme.getColorMode();
	return `${foregroundAnsi(CORAL, mode)}PI${foregroundAnsi(YELLOW, mode)}ON${RESET}`;
}

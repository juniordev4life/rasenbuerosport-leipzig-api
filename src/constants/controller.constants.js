/**
 * Controller colours FC27 draws above the controlled player in local
 * multiplayer (seen in every 2v2 recording so far). The lobby stores one per
 * human so the capture pipeline can turn "pink scored" into a person.
 */
export const CONTROLLER_COLORS = Object.freeze([
	"yellow",
	"cyan",
	"pink",
	"purple",
]);

/** Error message when two players of one game share a controller colour. */
export const CONTROLLER_COLOR_TAKEN = "Controller color taken";

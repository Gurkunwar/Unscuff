import { getCollection } from "astro:content";
import { API } from "./api";

/** The tools people can use now. The upload link needs the API, so it waits for that. */
export const liveTools = () =>
	getCollection("tools", ({ id }) => id !== "collect-files" || API !== "");

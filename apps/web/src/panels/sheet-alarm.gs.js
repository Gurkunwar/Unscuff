/**
 * Emails you when this sheet stops updating, loses rows or breaks.
 * It runs in your own Google account and sends nothing to anyone else.
 * To stop it, pick "stop" at the top and press Run.
 * @OnlyCurrentDoc
 */
const ALARM = {};

function start() {
	stop();
	ScriptApp.newTrigger("check").timeBased().everyHours(1).create();
	check();
}

function stop() {
	for (const trigger of ScriptApp.getProjectTriggers())
		ScriptApp.deleteTrigger(trigger);
}

function check() {
	const book = SpreadsheetApp.getActive();
	const store = PropertiesService.getDocumentProperties();
	const last = JSON.parse(store.getProperty("unscuff") || "{}");
	const now = Date.now();
	const news = [];
	const tab = book.getSheetByName(ALARM.tab);
	const state = { rows: 0, print: "", since: now, told: "" };
	if (!tab) news.push(`The tab “${ALARM.tab}” is gone or has a new name.`);
	else {
		const all = tab.getDataRange().getDisplayValues();
		const [head = [], ...body] = all;
		const rows = body.filter((row) => row.some((cell) => cell.trim() !== ""));
		state.rows = rows.length;
		state.print = Utilities.base64Encode(
			Utilities.computeDigest(
				Utilities.DigestAlgorithm.MD5,
				JSON.stringify(all),
				Utilities.Charset.UTF_8,
			),
		);
		state.since = state.print === last.print ? last.since : now;

		const hours = Math.floor((now - state.since) / 3600000);
		if (ALARM.quiet && hours >= ALARM.quiet)
			news.push(`Nothing has changed for more than ${ALARM.quiet} hours.`);
		if (
			ALARM.drop &&
			last.rows &&
			rows.length < last.rows * (1 - ALARM.drop / 100)
		)
			news.push(`Rows went from ${last.rows} to ${rows.length}.`);
		if (ALARM.errors) {
			const broken = [];
			all.forEach((row, r) => {
				row.forEach((cell, c) => {
					if (
						/^#(REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|ERROR!|NULL!)$/.test(cell)
					)
						broken.push(tab.getRange(r + 1, c + 1).getA1Notation());
				});
			});
			if (broken.length)
				news.push(
					`Broken formulas: ${broken.length}, starting at ${broken.slice(0, 5).join(", ")}.`,
				);
		}
		for (const name of ALARM.needed) {
			const at = head.findIndex(
				(h) => h.trim().toLowerCase() === name.trim().toLowerCase(),
			);
			if (at < 0) news.push(`The column “${name}” is gone.`);
			else {
				const blank = rows.filter((row) => row[at].trim() === "").length;
				if (blank)
					news.push(
						`${name} is blank in ${blank} ${blank === 1 ? "row" : "rows"}.`,
					);
			}
		}
	}
	// The same news is sent once, not every hour.
	state.told = news.map((line) => line.replace(/\d+/g, "")).join("|");
	if (news.length && state.told !== last.told)
		MailApp.sendEmail(
			Session.getEffectiveUser().getEmail(),
			`${book.getName()}: ${news.length === 1 ? news[0] : `${news.length} things to look at`}`,
			`${news.map((line) => `- ${line}`).join("\n")}\n\n${book.getUrl()}`,
		);
	// A sheet that lost its rows keeps the old count until they come back.
	if (news.some((line) => line.startsWith("Rows went"))) state.rows = last.rows;
	store.setProperty("unscuff", JSON.stringify(state));
}

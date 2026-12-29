import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const code = readFileSync(
	`${import.meta.dirname}/sheet-alarm.gs.js`,
	"utf8",
).replace(
	"ALARM = {}",
	`ALARM = ${JSON.stringify({ tab: "Leads", quiet: 24, drop: 20, errors: true, needed: ["Phone"] })}`,
);

/** A pretend Google Sheet and mailbox. */
function sheet() {
	const world = { rows: [], mail: [], triggers: [], now: 0, tab: "Leads" };
	const stored = {};
	const context = vm.createContext({
		Date: { now: () => world.now },
		SpreadsheetApp: {
			getActive: () => ({
				getName: () => "CRM",
				getUrl: () => "https://sheet",
				getSheetByName: (name) =>
					name === world.tab
						? {
								getDataRange: () => ({ getDisplayValues: () => world.rows }),
								getRange: (r, c) => ({
									getA1Notation: () => `${String.fromCharCode(64 + c)}${r}`,
								}),
							}
						: null,
			}),
		},
		PropertiesService: {
			getDocumentProperties: () => ({
				getProperty: (key) => stored[key] ?? null,
				setProperty: (key, value) => {
					stored[key] = value;
				},
			}),
		},
		MailApp: { sendEmail: (...mail) => world.mail.push(mail) },
		Session: { getEffectiveUser: () => ({ getEmail: () => "me" }) },
		Utilities: {
			computeDigest: (_, text) => text,
			base64Encode: (text) => text,
			DigestAlgorithm: {},
			Charset: {},
		},
		ScriptApp: {
			getProjectTriggers: () => [...world.triggers],
			deleteTrigger: (t) => world.triggers.splice(world.triggers.indexOf(t), 1),
			newTrigger: (name) => ({
				timeBased: () => ({
					everyHours: () => ({ create: () => world.triggers.push(name) }),
				}),
			}),
		},
	});
	vm.runInContext(code, context);
	/** One check, some hours later. Returns the email, if one was sent. */
	world.after = (hours) => {
		world.now += hours * 3_600_000;
		world.mail = [];
		context.check();
		return world.mail[0]?.[2].split("\n\n")[0];
	};
	world.start = context.start;
	return world;
}
const leads = (n) => [
	["Name", "Phone"],
	...Array.from({ length: n }, (_, i) => [`Lead ${i}`, `98${i}`]),
];

test("the sheet alarm writes once for each problem", () => {
	const s = sheet();
	s.rows = leads(10);
	s.start();
	s.start();
	assert.equal(s.triggers.length, 1);
	assert.equal(s.after(1), undefined);
	assert.equal(s.after(23), "- Nothing has changed for more than 24 hours.");
	assert.equal(s.after(5), undefined);
	s.rows = leads(5);
	assert.equal(s.after(1), "- Rows went from 10 to 5.");
	assert.equal(s.after(1), undefined);
	s.rows = leads(10);
	assert.equal(s.after(1), undefined);
	s.rows[3][1] = "#REF!";
	assert.equal(s.after(1), "- Broken formulas: 1, starting at B4.");
	s.rows[3][1] = "";
	assert.equal(s.after(1), "- Phone is blank in 1 row.");
	s.tab = "Old";
	assert.match(s.after(1), /tab “Leads” is gone/);
});

export const categories = {
	files: {
		name: "Files",
		intro: "Merge, combine, convert and split spreadsheets.",
	},
	cleaning: {
		name: "Cleaning",
		intro: "Fix duplicates, phone numbers, dates, names and PIN codes.",
	},
	money: {
		name: "Money and tax",
		intro: "Bank statements, GSTIN numbers and amounts in words.",
	},
	understand: {
		name: "Understand",
		intro: "Check a file, compare two versions or get a report.",
	},
	collect: {
		name: "Collect files",
		intro: "For files that other people send you.",
	},
	students: {
		name: "Students",
		intro: "Everyday helpers for marks and attendance.",
	},
};

export type Category = keyof typeof categories;
export const categoryIds = Object.keys(categories) as Category[];

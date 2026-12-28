/** The files behind "Try it with sample files". They go through the engine like any other file. */
export const sampleFiles = () => ({
	left: new File(
		[
			`Invoice,Customer code,Item,Amount (₹)
INV-2041,C-104,Basmati rice 25 kg,2450
INV-2042,C-117,Toor dal 10 kg,1680
INV-2043,C-104,Mustard oil 5 L,890
INV-2044,C-131,Sugar 50 kg,2250
INV-2045,C-122,Atta 10 kg,460
INV-2046,C-140,Tea 1 kg,540`,
		],
		"Orders.csv",
	),
	right: new File(
		[
			`Code,Shop name,City
C-104,Gupta Stores,Ludhiana
C-117,Meera Traders,Jaipur
C-122,New Bharat Kirana,Indore
C-131,Sai Provision,Pune
C-150,Anand Mart,Surat`,
		],
		"Customers.csv",
	),
});

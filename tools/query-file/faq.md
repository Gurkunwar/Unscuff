### Do I need to know SQL?

No. Filter, Group and Total write the SQL for you, and you can watch it change as you press them. Edit it yourself when you want more.

### Can I query two files together?

Yes. Add both files. Each one becomes a table, and so does every sheet of a workbook. Write a JOIN on the column they share. To do it without SQL, use Merge two sheets.

### Which SQL can I use?

DuckDB’s, which is close to PostgreSQL. Joins, window functions, `WITH` and `PIVOT` all work. Use `today()` for today’s date.

### What happens to messy dates and amounts?

Amounts like ₹ 1,20,000 become real numbers and dates become real dates, so you can add and sort them. If a cell can’t be read, it is left blank and we tell you how many there are.

### How big can my file be?

Files with a million rows work on a laptop. The limit is your browser’s memory, so a phone manages less. The first time, the tool also downloads its SQL engine, about 8 MB.

### Are my files uploaded?

No. The database runs inside your browser and goes away when you close the page.

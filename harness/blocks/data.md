### Data (data block)
- Treat input data as read-only; write cleaned data and results to new files.
- Before analysis, show shape, column types, missing values and a few rows. Use `merge(validate=...)` and check row counts before and after joins and filters. Never print whole datasets or raw personal rows; read only the columns or chunks you need from big files.
- Split train/validation/test before fitting any preprocessing or model; split by entity or time when rows depend on each other.
- Run changed notebooks top to bottom in a fresh kernel. Before long training, fix random seeds and run a few batches first.


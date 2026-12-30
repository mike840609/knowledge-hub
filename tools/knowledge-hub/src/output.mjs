/** One JSON value per line. Escape terminal controls without losing data on a JSON round trip. */
export function printJson(value) {
  const output = JSON.stringify(value).replace(/[\u007f-\u009f\u2028\u2029]/g, char =>
    "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
  process.stdout.write(output + "\n");
}

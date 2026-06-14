#!/usr/bin/env node

const { Command } = require("commander");
const sqlite3 = require("sqlite3").verbose();
const dayjs = require("dayjs");
const Table = require("cli-table3");
const chalk = require("chalk");

// ================= DATABASE =================

const db = new sqlite3.Database("./tracker.db");


db.serialize(() => {
  db.run(`
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            running INTEGER DEFAULT 1,
            start_time TEXT NOT NULL,
            end_time TEXT,
            duration INTEGER DEFAULT 0,

            FOREIGN KEY(task_id)
        )
    `);
});

// ================= HELPERS =================

function formatDuration(minutes) {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;

  return `${String(hrs).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m`;
}

// ================= START =================

function startTask(taskName) {
  db.get("SELECT * FROM tasks WHERE running = 1", [], (err, row) => {
    if (err) {
      console.log(err.message);
      return;
    }

    if (row) {
      console.log(chalk.red(`Task already running: ${row.name}`));
      return;
    }

    db.run(
      `
                INSERT INTO tasks(name,start_time)
                VALUES (?,?)
                `,
      [taskName, new Date().toISOString()],
      (err) => {
        if (err) {
          console.log(err.message);
          return;
        }

        console.log(chalk.green(`Started: ${taskName}`));
      },
    );
  });
}

// ================= STOP =================

function stopTask() {
  db.get(
    `
        SELECT *
        FROM tasks
        WHERE end_time IS NULL
        ORDER BY id DESC
        LIMIT 1
        `,
    [],
    (err, task) => {
      if (!task) {
        console.log(chalk.yellow("No active task."));
        return;
      }

      const endTime = new Date();

      const duration = Math.floor(
        (endTime - new Date(task.start_time)) / 60000,
      );

      db.run(
        `
                UPDATE tasks
                SET end_time=?,
                    duration=?
                WHERE id=?
                `,
        [endTime.toISOString(), duration, task.id],
        () => {
          console.log(chalk.cyan(`Stopped: ${task.name}`));

          console.log(chalk.green(`Duration: ${formatDuration(duration)}`));
        },
      );
    },
  );
}

// ================= CURRENT =================

function currentTask() {
  db.get(
    `
        SELECT *
        FROM tasks
        WHERE end_time IS NULL
        ORDER BY id DESC
        LIMIT 1
        `,
    [],
    (err, task) => {
      if (!task) {
        console.log(chalk.yellow("No running task."));
        return;
      }

      const elapsed = Math.floor(
        (new Date() - new Date(task.start_time)) / 60000,
      );

      console.log("");
      console.log(chalk.green("Current Task"));
      console.log("---------------------");
      console.log(`Task     : ${task.name}`);
      console.log(`Started  : ${task.start_time}`);
      console.log(`Running  : ${formatDuration(elapsed)}`);
      console.log("");
    },
  );
}

// ================= REPORT =================

function dailyReport() {
  const today = dayjs().format("YYYY-MM-DD");

  db.all(
    `
        SELECT *
        FROM tasks
        WHERE DATE(start_time)=?
        ORDER BY start_time ASC
        `,
    [today],
    (err, rows) => {
      if (!rows.length) {
        console.log(chalk.yellow("No tasks found today."));
        return;
      }

      let total = 0;

      const table = new Table({
        head: ["#", "Task", "Duration", "Done"],
        colWidths: [5, 35, 15, 10],
      });

      rows.forEach((task, idx) => {
        total += task.duration;

        table.push([idx + 1, task.name, formatDuration(task.duration), "✓"]);
      });

      console.log("");
      console.log(chalk.green(`Date: ${dayjs().format("ddd, DD MMM YYYY")}`));

      console.log(table.toString());

      console.log(chalk.blue(`DAY TOTAL: ${formatDuration(total)}`));

      console.log("");
    },
  );
}

// ================= WEEKLY =================

function weeklyReport() {
  const weekStart = dayjs().subtract(7, "day").format("YYYY-MM-DD");

  db.all(
    `
        SELECT
            name,
            SUM(duration) AS total_duration
        FROM tasks
        WHERE DATE(start_time)>=?
        GROUP BY name
        ORDER BY total_duration DESC
        `,
    [weekStart],
    (err, rows) => {
      if (!rows.length) {
        console.log("No weekly data.");
        return;
      }

      const table = new Table({
        head: ["Task", "Total Time"],
      });

      rows.forEach((row) => {
        table.push([row.name, formatDuration(row.total_duration)]);
      });

      console.log("");
      console.log(chalk.magenta("Weekly Report"));

      console.log(table.toString());
      console.log("");
    },
  );
}

// ================= STATS =================

function stats() {
  db.get(
    `
        SELECT
            COUNT(*) as totalTasks,
            SUM(duration) as totalMinutes
        FROM tasks
        `,
    [],
    (err, row) => {
      console.log("");

      console.log(chalk.green("Overall Statistics"));

      console.log("----------------------");

      console.log(`Total Tasks    : ${row.totalTasks}`);

      console.log(`Total Time     : ${formatDuration(row.totalMinutes || 0)}`);

      console.log("");
    },
  );
}

// ================= CLI =================

const program = new Command();

program
  .name("tracker")
  .description("Productivity Tracker CLI")
  .version("1.0.0");

program.command("start <task>").description("Start a task").action(startTask);

program.command("stop").description("Stop current task").action(stopTask);

program
  .command("current")
  .description("Show current running task")
  .action(currentTask);

program.command("report").description("Today's report").action(dailyReport);

program.command("weekly").description("Weekly report").action(weeklyReport);

program.command("stats").description("Overall stats").action(stats);

program.parse();

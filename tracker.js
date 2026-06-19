#!/usr/bin/env node

const { Command } = require("commander");
const sqlite3 = require("sqlite3").verbose();
const dayjs = require("dayjs");
const Table = require("cli-table3");
const chalk = require("chalk");

// ================= DATABASE =================

const db = new sqlite3.Database("/home/arsrivastawa/task-tracker/tracker.db");

db.serialize(() => {
  db.run(`
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    `);
});

db.serialize(() => {
  db.run(`
        CREATE TABLE IF NOT EXISTS task_sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER,
            start_time TEXT NOT NULL,
            end_time TEXT,
            duration INTEGER DEFAULT 0,

            FOREIGN KEY(task_id) REFERENCES tasks(id)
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

function startTask(taskId) {
  db.get(`SELECT * FROM tasks WHERE id=?`, [taskId], (err, task) => {
    if (err) {
      console.log(err.message);
      return;
    }

    if (!task) {
      console.log(chalk.yellow(`Task not found: ${taskId}`));
      return;
    }

    db.get(
      `
        SELECT
          t.name,
          ts.start_time
        FROM tasks t
        JOIN task_sessions ts
          ON t.id = ts.task_id
        WHERE ts.end_time IS NULL
        LIMIT 1
        `,
      [],
      (err, runningTask) => {
        if (err) {
          console.log(err.message);
          return;
        }

        if (runningTask) {
          console.log(chalk.red(`Task already running: ${runningTask.name}`));
          return;
        }

        db.run(
          `
            INSERT INTO task_sessions(
              task_id,
              start_time
            )
            VALUES (?,?)
            `,
          [taskId, new Date().toISOString()],
          function (err) {
            if (err) {
              console.log(err.message);
              return;
            }

            console.log(chalk.green(`Started: ${task.name}`));

            console.log(`Session ID: ${this.lastID}`);
          },
        );
      },
    );
  });
}

// ================= ADD MANUALLY =================

function addManual(taskId, startTime, endTime) {
  db.get(`SELECT * FROM tasks WHERE id=?`, [taskId], (err, task) => {
    if (err) {
      console.log(err.message);
      return;
    }

    if (!task) {
      console.log(chalk.yellow(`Task not found: ${taskId}`));
      return;
    }

    const today = dayjs().format("YYYY-MM-DD");

    const start = new Date(`${today}T${startTime}:00`);
    const end = new Date(`${today}T${endTime}:00`);

    if (isNaN(start) || isNaN(end)) {
      console.log(chalk.red("Invalid time format. Use HH:mm"));
      return;
    }

    if (end <= start) {
      console.log(chalk.red("End time must be after start time"));
      return;
    }

    const duration = Math.floor((end - start) / 60000);

    db.run(
      `
        INSERT INTO task_sessions(
          task_id,
          start_time,
          end_time,
          duration
        )
        VALUES (?, ?, ?, ?)
        `,
      [taskId, start.toISOString(), end.toISOString(), duration],
      function (err) {
        if (err) {
          console.log(err.message);
          return;
        }

        console.log(chalk.green(`Added manual session for ${task.name}`));

        console.log(`Duration: ${formatDuration(duration)}`);
      },
    );
  });
}

// ================= ADD TASK =================

function addTask(taskname) {
  db.run(
    `
        INSERT INTO tasks(name,created_at)
        VALUES (?,?)
    `,
    [taskname, new Date().toISOString()],
    (err) => {
      if (err) {
        console.log(err.message);
        return;
      }

      console.log(chalk.green(`Task added: ${taskname}`));
    },
  );
}

// ================= LIST TASKS =================

function listTasks() {
  db.all(
    `
        SELECT *
        FROM tasks
        ORDER BY created_at ASC
        `,
    [],
    (err, rows) => {
      if (!rows.length) {
        console.log(chalk.yellow("No tasks found."));
        return;
      }

      const table = new Table({
        head: ["#", "Task", "Created At"],
        colWidths: [5, 35, 25],
      });

      rows.forEach((task, idx) => {
        table.push([task.id, task.name, task.created_at]);
      });

      console.log("");
      console.log(chalk.green("Task List"));
      console.log(table.toString());
      console.log("");
    },
  );
}

// ================= DELETE TASK =================

function deleteTask(taskId) {
  db.run(
    `
        DELETE FROM tasks
        WHERE id=?
        `,
    [taskId],
    (err) => {
      if (err) {
        console.log(err.message);
        return;
      }

      console.log(chalk.green(`Task deleted: ${taskId}`));
    },
  );
}

// ================= STOP =================

function stopTask() {
  db.get(
    `
        SELECT
        ts.id,
        t.name,
        ts.start_time
        FROM task_sessions ts
        JOIN tasks t
            ON ts.task_id = t.id
        WHERE end_time IS NULL
        ORDER BY ts.id DESC
        LIMIT 1
        `,
    [],
    (err, task) => {
      if (err) {
        console.log(err);
        return;
      }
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
                UPDATE task_sessions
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

// ================= REMOVE TASK SESSION BY DATE =================

function removeTaskSessionByDate(taskId, dateStr) {
  const [day, month, year] = dateStr.split("-");
  const targetDate = `${year}-${month}-${day}`;

  if (!taskId) {
    console.log("Invalid task ID");
    return;
  }

  if (!/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
    console.log("Invalid date format");
    return;
  }

  db.run(
    `
        DELETE FROM task_sessions
        WHERE DATE(start_time, 'localtime') = ?
        AND task_id = ?
        `,
    [targetDate, taskId],
    function (err) {
      if (err) {
        console.log(err.message);
        return;
      }

      if (this.changes === 0) {
        console.log(
          chalk.yellow("No task sessions found for the specified date."),
        );
      } else {
        console.log(
          chalk.green(
            `Deleted ${this.changes} task session(s) for ${dateStr}.`,
          ),
        );
      }
    },
  );
}

// ================= CURRENT =================

function currentTask() {
  db.get(
    `
        SELECT
        ts.id,
        t.name,
        ts.start_time,
        ts.duration
        FROM task_sessions ts
        JOIN tasks t
            ON ts.task_id = t.id
        WHERE ts.end_time IS NULL
        LIMIT 1;
        `,
    [],
    (err, task) => {
      if (err) {
        console.log(err);
        return;
      }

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

function dailyReport(dateStr) {
  let reportDate;

  if (dateStr) {
    const [day, month, year] = dateStr.split("-");
    reportDate = `${year}-${month}-${day}`;

    if (!/^\d{2}-\d{2}-\d{4}$/.test(dateStr)) {
      console.log("Invalid date format");
      return;
    }
  } else {
    reportDate = dayjs().format("YYYY-MM-DD");
  }

  //   const today = dayjs().format("YYYY-MM-DD");

  db.all(
    `
        SELECT
            t.id,
            t.name,
            SUM(ts.duration) AS duration
        FROM task_sessions ts
        JOIN tasks t
            ON ts.task_id = t.id
        WHERE DATE(ts.start_time, 'localtime') = ?
        GROUP BY t.id, t.name
        ORDER BY duration DESC
        `,
    [reportDate],
    (err, rows) => {
      if (err) {
        console.log(err);
        return;
      }
      if (rows && !rows.length) {
        console.log(chalk.yellow("No tasks found for the specified date."));
        return;
      }

      let total = 0;

      const table = new Table({
        head: ["#", "Task", "Duration"],
        colWidths: [5, 35, 15],
      });

      rows.forEach((task, idx) => {
        total += task.duration;

        table.push([idx + 1, task.name, formatDuration(task.duration)]);
      });

      console.log("");
      console.log(chalk.white(`Date: ${reportDate}`));
      console.log(table.toString());

      console.log(chalk.white(`DAY TOTAL: ${formatDuration(total)}`));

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

program.command("start <taskId>").description("Start a task").action(startTask);

program.command("add <taskName>").description("Add new task").action(addTask);

program
  .command("rts <taskId> <date>")
  .description("Remove task session by date")
  .action(removeTaskSessionByDate);

program.command("list").description("List all tasks").action(listTasks);

program
  .command("manual <taskId> <startTime> <endTime>")
  .description("Add a completed session manually")
  .action(addManual);

program
  .command("delete <taskId>")
  .description("Delete a task")
  .action(deleteTask);

program.command("stop").description("Stop current task").action(stopTask);

program
  .command("current")
  .description("Show current running task")
  .action(currentTask);

program
  .command("report [date]")
  .description("Today's report")
  .action(dailyReport);

program.command("weekly").description("Weekly report").action(weeklyReport);

program.command("stats").description("Overall stats").action(stats);

program.parse();

// US-013: Cover report aggregates (ปก)

// Returns all data needed to render the cover report page.
// Returns: { school_info, class_info, subject_info, teacher_name, homeroom_teacher_name,
//            subject_group_head_user_id, subject_group_head_name,
//            total_students, grade_dist, special_grade_counts, char_dist, rtw_dist, dev_activity }
function resolveSubjectGroupHead_(subjectGroup) {
  var normalizedGroup = String(subjectGroup || '').trim();
  if (!normalizedGroup) return { user_id: '', full_name: '' };
  try {
    if (typeof ensureSubjectGroupHeadsSchema_ === 'function') ensureSubjectGroupHeadsSchema_();
    var assignment = dbGetAll('SubjectGroupHeads').filter(function(row) {
      return String(row.subject_group || '').trim() === normalizedGroup;
    })[0];
    if (!assignment || !String(assignment.head_user_id || '').trim()) {
      return { user_id: '', full_name: '' };
    }
    var headUserId = String(assignment.head_user_id).trim();
    var user = dbFindOne('Users', 'user_id', headUserId);
    return {
      user_id: headUserId,
      full_name: user ? String(user.full_name || '').trim() : ''
    };
  } catch (e) {
    // Older databases remain reportable until the normal schema ensure path
    // creates SubjectGroupHeads.
    return { user_id: '', full_name: '' };
  }
}

function summarizeReportFinalGrades_(rows, subjectId, studentIds, classLevel, totalStudents) {
  var gradeLabels = [4, 3.5, 3, 2.5, 2, 1.5, 1, 0];
  var gradeCounts = {};
  var specialGradeCounts = { 'ร': 0, 'มส': 0 };
  var studentSet = {};
  gradeLabels.forEach(function(grade) { gradeCounts[String(grade)] = 0; });
  (studentIds || []).forEach(function(studentId) { studentSet[String(studentId)] = true; });
  var isSecondary = isSecondarySummativeLevel_(classLevel);

  (rows || []).forEach(function(row) {
    if (String(row.subject_id) !== String(subjectId) || !studentSet[String(row.student_id)]) return;
    if (row.final_grade === null || row.final_grade === undefined) return;
    var finalGrade = String(row.final_grade).trim();
    if (!finalGrade) return;
    if (isSecondary && Object.prototype.hasOwnProperty.call(specialGradeCounts, finalGrade)) {
      specialGradeCounts[finalGrade]++;
      return;
    }
    if (Object.prototype.hasOwnProperty.call(gradeCounts, finalGrade)) gradeCounts[finalGrade]++;
  });

  return {
    grade_dist: gradeLabels.map(function(grade) {
      var count = gradeCounts[String(grade)] || 0;
      return {
        grade: grade,
        count: count,
        pct: totalStudents > 0 ? Math.round(count * 100 / totalStudents * 10) / 10 : 0
      };
    }),
    special_grade_counts: specialGradeCounts
  };
}

function getReportData(token, class_id, subject_id) {
  var session = requireSession_(token);
  var access = requireSubjectAccess_(session, class_id, subject_id);
  var cls = access.class_info;
  var subj = access.subject_info;

  // School info (single-row table)
  var schoolRows = dbGetAll('SchoolInfo');
  var school_info = schoolRows.length > 0 ? schoolRows[0] : {};

  // Teacher assigned to this (class, subject)
  var enrollment = dbGetAll('Enrollments').filter(function(e) {
    return e.class_id === class_id && e.subject_id === subject_id;
  });
  var teacher_names = enrollment.map(function(row) {
    if (!row.teacher_user_id) return '';
    var teacher = dbFindOne('Users', 'user_id', row.teacher_user_id);
    return teacher ? teacher.full_name || '' : '';
  }).filter(String).filter(function(name, index, names) { return names.indexOf(name) === index; });
  var teacher_name = teacher_names[0] || '';

  // Homeroom teachers. Supports the new JSON list and the old single-teacher field.
  var homeroom_teacher_names = getHomeroomTeacherNames(cls);
  var homeroom_teacher_name = homeroom_teacher_names.join(', ');
  var subject_group_head = resolveSubjectGroupHead_(subj.subject_group);

  // Students in this class
  var students = dbFind('Students', 'class_id', class_id);
  students.sort(function(a, b) { return Number(a.seq_no) - Number(b.seq_no); });
  var total_students = students.length;
  var studentIds = students.map(function(s) { return s.student_id; });

  // --- Grade distribution from SummativeScores ---
  var allSummative = isCurriculumLevel_(cls.level) ? [] : dbGetAll('SummativeScores');
  var gradeLabels = [4, 3.5, 3, 2.5, 2, 1.5, 1, 0];
  var gradeSummary = summarizeReportFinalGrades_(allSummative, subject_id, studentIds, cls.level, total_students);
  var grade_dist = gradeSummary.grade_dist;

  // --- Characteristics distribution ---
  var allChar = dbGetAll('Characteristics');
  var charBuckets = ['ดีเยี่ยม', 'ดี', 'ผ่านเกณฑ์', 'ไม่ผ่าน'];
  var charCounts = { 'ดีเยี่ยม': 0, 'ดี': 0, 'ผ่านเกณฑ์': 0, 'ไม่ผ่าน': 0 };
  allChar.forEach(function(row) {
    if (row.subject_id !== subject_id) return;
    if (studentIds.indexOf(row.student_id) === -1) return;
    var lbl = row.label;
    if (lbl && charCounts[lbl] !== undefined) charCounts[lbl]++;
  });
  var char_dist = charBuckets.map(function(b) {
    var cnt = charCounts[b] || 0;
    return {
      label: b,
      count: cnt,
      pct: total_students > 0 ? Math.round(cnt * 100 / total_students * 10) / 10 : 0
    };
  });

  // --- Read-Think-Write distribution ---
  var allRtw = dbGetAll('ReadThinkWrite');
  var rtwBuckets = ['ดีเยี่ยม', 'ดี', 'ผ่านเกณฑ์', 'ไม่ผ่าน'];
  var rtwCounts = { 'ดีเยี่ยม': 0, 'ดี': 0, 'ผ่านเกณฑ์': 0, 'ไม่ผ่าน': 0 };
  allRtw.forEach(function(row) {
    if (row.subject_id !== subject_id) return;
    if (studentIds.indexOf(row.student_id) === -1) return;
    var lbl = row.label;
    if (lbl && rtwCounts[lbl] !== undefined) rtwCounts[lbl]++;
  });
  var rtw_dist = rtwBuckets.map(function(b) {
    var cnt = rtwCounts[b] || 0;
    return {
      label: b,
      count: cnt,
      pct: total_students > 0 ? Math.round(cnt * 100 / total_students * 10) / 10 : 0
    };
  });

  // --- กิจกรรมพัฒนาผู้เรียน from DevActivity ---
  var devCounts = { 'ผ่าน': 0, 'ไม่ผ่าน': 0, 'ร': 0, 'มส': 0 };
  var devMap = {};
  try {
    var allDev = dbGetAll('DevActivity');
    allDev.forEach(function(row) {
      if (row.subject_id !== subject_id) return;
      if (studentIds.indexOf(row.student_id) === -1) return;
      devMap[row.student_id] = row.result || '';
      var r = row.result;
      if (r && devCounts[r] !== undefined) devCounts[r]++;
    });
  } catch (e) {
    // DevActivity tab may not exist yet — ok, counts stay 0
  }

  // Build per-student dev activity list
  var dev_students = students.map(function(s) {
    return { student_id: s.student_id, full_name: s.full_name, seq_no: s.seq_no, result: devMap[s.student_id] || '' };
  });

  var report = {
    school_info: school_info,
    class_info: withClassLabel(cls),
    subject_info: subj,
    teacher_name: teacher_name,
    teacher_names: teacher_names,
    homeroom_teacher_name: homeroom_teacher_name,
    homeroom_teacher_names: homeroom_teacher_names,
    subject_group_head_user_id: subject_group_head.user_id,
    subject_group_head_name: subject_group_head.full_name,
    total_students: total_students,
    grade_dist: grade_dist,
    special_grade_counts: gradeSummary.special_grade_counts,
    char_dist: char_dist,
    rtw_dist: rtw_dist,
    dev_counts: devCounts,
    dev_students: dev_students,
    can_edit: true
  };
  if (isCurriculumLevel_(cls.level)) {
    var curriculum = getCurriculumData(token, class_id, subject_id);
    report.curriculum_data = curriculum;
    report.grade_dist = gradeLabels.map(function(g) {
      var count = curriculum.students.filter(function(student) { return student.final_grade !== '' && Number(student.final_grade) === g; }).length;
      return { grade: g, count: count, pct: total_students ? Math.round(count * 1000 / total_students) / 10 : 0 };
    });
    report.ability_dist = ['เชี่ยวชาญ', 'ชำนาญ', 'พัฒนา', 'เริ่มต้น'].map(function(label) {
      var count = curriculum.students.filter(function(student) { return student.ability === label; }).length;
      return { label: label, count: count, pct: total_students ? Math.round(count * 1000 / total_students) / 10 : 0 };
    });
  }
  return report;
}

function buildReportAttendanceTerm_(term, classId, subjectId, students, studentSet, allAttendance, holidaySet) {
  if (!term || !term.configured) {
    return { semester: term ? term.semester : '', academic_year: term ? term.academic_year : '', configured: false,
      scheduled_sessions: 0,
      sessions: [], students: students.map(function(student) {
        return { student_id: student.student_id, seq_no: student.seq_no, student_code: student.student_code || '',
          full_name: student.full_name || '', present: 0, leave: 0, absent: 0, total: 0, scheduled: 0, unchecked: 0, attendance: {} };
      }), holiday_notes: [], summary: {} };
  }
  var schedule = subjectScheduleRows_(classId, subjectId, term);
  var sessions = [];
  subjectAttendanceWeeksForTerm_(term, holidaySet, schedule).forEach(function(weekSessions, weekIndex) {
    weekSessions.forEach(function(item) {
      sessions.push({ date: item.date, day_of_week: item.day_of_week, period: item.period, week: weekIndex + 1 });
    });
  });
  var scheduledCount = sessions.length;
  var sessionSet = {};
  sessions.forEach(function(item) { sessionSet[item.date + '|' + item.period] = true; });
  var summary = summarizeReportAttendanceRows_(allAttendance, subjectId, studentSet, sessionSet, null);
  var enrichedSummary = {};
  var reportStudents = students.map(function(student) {
    var totals = summary.totals[student.student_id] || { present: 0, leave: 0, absent: 0, total: 0 };
    var unchecked = Math.max(0, scheduledCount - totals.total);
    enrichedSummary[student.student_id] = {
      present: totals.present,
      leave: totals.leave,
      absent: totals.absent,
      total: totals.total,
      scheduled: scheduledCount,
      unchecked: unchecked
    };
    return {
      student_id: student.student_id, seq_no: student.seq_no, student_code: student.student_code || '',
      full_name: student.full_name || '', present: totals.present, leave: totals.leave,
      absent: totals.absent, total: totals.total, scheduled: scheduledCount, unchecked: unchecked,
      attendance: summary.by_student[student.student_id] || {}
    };
  });
  return {
    semester: term.semester, academic_year: term.academic_year, configured: true,
    start_date: formatDateISO(term.start_date), end_date: formatDateISO(term.end_date),
    scheduled_sessions: scheduledCount,
    sessions: sessions, students: reportStudents,
    holiday_notes: getReportAttendanceHolidayNotes(sessions.map(function(item) { return item.date; })),
    summary: enrichedSummary
  };
}

// Full printable ป.พ.5 report packet data.
// Returns the cover aggregates above plus row-level data for the 17-page A4
// HTML report book rendered by class_report.html.
function getReportBookData(token, class_id, subject_id) {
  if (typeof ensureAcademicTermsSchema_ === 'function') ensureAcademicTermsSchema_();
  var d = getReportData(token, class_id, subject_id);
  var students = dbFind('Students', 'class_id', class_id);
  students.sort(function(a, b) { return Number(a.seq_no) - Number(b.seq_no); });
  var studentIds = students.map(function(s) { return s.student_id; });
  var studentSet = {};
  studentIds.forEach(function(id) { studentSet[id] = true; });

  var indicators = d.curriculum_data ? [] : dbFind('Indicators', 'subject_id', subject_id);
  indicators.sort(function(a, b) { return Number(a.display_order) - Number(b.display_order); });

  var formativeScoreMap = {};
  (d.curriculum_data ? [] : dbGetAll('IndicatorScores')).forEach(function(row) {
    if (row.subject_id !== subject_id || !studentSet[row.student_id]) return;
    if (!formativeScoreMap[row.student_id]) formativeScoreMap[row.student_id] = {};
    formativeScoreMap[row.student_id][row.indicator_id] = row.score === '' ? '' : Number(row.score);
  });

  var formative_students = students.map(function(student) {
    var scores = formativeScoreMap[student.student_id] || {};
    var total = 0;
    var hasScore = false;
    indicators.forEach(function(ind) {
      var val = scores[ind.indicator_id];
      if (val !== '' && val !== null && val !== undefined && !isNaN(Number(val))) {
        total += Number(val);
        hasScore = true;
      }
    });
    return {
      student_id: student.student_id,
      seq_no: student.seq_no,
      student_code: student.student_code || '',
      full_name: student.full_name || '',
      scores: scores,
      total: hasScore ? total : ''
    };
  });

  var summativeMap = {};
  (d.curriculum_data ? [] : dbGetAll('SummativeScores')).forEach(function(row) {
    if (row.subject_id !== subject_id || !studentSet[row.student_id]) return;
    summativeMap[row.student_id] = {
      coursework: reportValueOrBlank(row.coursework),
      midterm: reportValueOrBlank(row.midterm),
      final: reportValueOrBlank(row.final),
      total: reportValueOrBlank(row.total),
      computed_grade: reportValueOrBlank(row.computed_grade),
      makeup_grade: reportValueOrBlank(row.makeup_grade),
      final_grade: reportValueOrBlank(row.final_grade)
    };
  });
  var summative_students = students.map(function(student) {
    var score = summativeMap[student.student_id] || {};
    return {
      student_id: student.student_id,
      seq_no: student.seq_no,
      student_code: student.student_code || '',
      full_name: student.full_name || '',
      coursework: reportValueOrBlank(score.coursework),
      midterm: reportValueOrBlank(score.midterm),
      final: reportValueOrBlank(score.final),
      total: reportValueOrBlank(score.total),
      computed_grade: reportValueOrBlank(score.computed_grade),
      makeup_grade: reportValueOrBlank(score.makeup_grade),
      final_grade: reportValueOrBlank(score.final_grade)
    };
  });

  var attendanceConfig = getAttendanceConfig();
  var holidaySet = getHolidayDateSet();
  var attendanceYearDates = {};
  buildAttendanceWeeks(attendanceConfig.start_date, attendanceConfig.required_days, holidaySet).forEach(function(weekDates) {
    weekDates.forEach(function(date) { attendanceYearDates[formatDateISO(date)] = true; });
  });
  var scheduleTerm = subjectScheduleTerm_();
  var subjectSchedule = subjectScheduleRows_(class_id, subject_id, scheduleTerm);
  var attendanceCalendar = [];
  buildSubjectAttendanceSessions(attendanceConfig.start_date, attendanceConfig.required_days, holidaySet, subjectSchedule)
    .forEach(function(weekSessions, weekIndex) {
      weekSessions.forEach(function(item) {
        attendanceCalendar.push({ date: item.date, day_of_week: item.day_of_week, period: item.period, week: weekIndex + 1 });
      });
    });
  var attendanceCalendarSet = {};
  attendanceCalendar.forEach(function(item, index) { attendanceCalendarSet[item.date + '|' + item.period] = index; });
  var allAttendance = dbGetAll('Attendance');
  var lastAttendanceIndex = -1;
  allAttendance.forEach(function(row) {
    var status = reportNormalizeAttendanceStatus(row.status);
    if (row.subject_id !== subject_id || !studentSet[row.student_id] || ['/', 'ล', 'ข'].indexOf(status) === -1) return;
    var dateStr = reportNormalizeAttendanceDate(row.date);
    var key = dateStr + '|' + Number(row.period);
    if (attendanceCalendarSet[key] !== undefined && attendanceCalendarSet[key] > lastAttendanceIndex) {
      lastAttendanceIndex = attendanceCalendarSet[key];
    }
  });
  var attendance_sessions = attendanceCalendar.slice(0, lastAttendanceIndex >= 0 ? lastAttendanceIndex + 1 : 24);
  var attendance_holiday_notes = getReportAttendanceHolidayNotes(attendance_sessions.map(function(item) { return item.date; }));
  var attendanceDateSet = {};
  attendance_sessions.forEach(function(item) { attendanceDateSet[item.date + '|' + item.period] = true; });
  var attendanceSummary = summarizeReportAttendanceRows_(allAttendance, subject_id, studentSet, attendanceDateSet, attendanceYearDates);
  var attendance_students = students.map(function(student) {
    var totals = attendanceSummary.totals[student.student_id] || { present: 0, leave: 0, absent: 0, total: 0 };
    return {
      student_id: student.student_id,
      seq_no: student.seq_no,
      student_code: student.student_code || '',
      full_name: student.full_name || '',
      present: totals.present,
      leave: totals.leave,
      absent: totals.absent,
      total: totals.total,
      attendance: attendanceSummary.by_student[student.student_id] || {}
    };
  });

  var attendance_terms = null;
  var attendance_annual_summary = [];
  var studentMapForAudit = {};
  students.forEach(function(student) {
    studentMapForAudit[String(student.student_id)] = {
      seq_no: student.seq_no,
      full_name: student.full_name || String(student.student_id)
    };
  });
  var attendance_audit = null;
  var reportYear = String((d.school_info || {}).academic_year || '');
  if (isPrimaryAttendanceLevel_(d.class_info.level)) {
    var termOne = resolveAttendanceTerm_('1', reportYear, d.class_info.level);
    var termTwo = resolveAttendanceTerm_('2', reportYear, d.class_info.level);
    attendance_terms = {
      '1': buildReportAttendanceTerm_(termOne, class_id, subject_id, students, studentSet, allAttendance, holidaySet),
      '2': buildReportAttendanceTerm_(termTwo, class_id, subject_id, students, studentSet, allAttendance, holidaySet)
    };
    var term1Scheduled = Number(attendance_terms['1'].scheduled_sessions || 0);
    var term2Scheduled = Number(attendance_terms['2'].scheduled_sessions || 0);
    var scheduledTotal = term1Scheduled + term2Scheduled;
    attendance_annual_summary = students.map(function(student) {
      var one = attendance_terms['1'].summary[student.student_id] || { present: 0, leave: 0, absent: 0, total: 0, scheduled: term1Scheduled, unchecked: term1Scheduled };
      var two = attendance_terms['2'].summary[student.student_id] || { present: 0, leave: 0, absent: 0, total: 0, scheduled: term2Scheduled, unchecked: term2Scheduled };
      var present = one.present + two.present;
      var leave = one.leave + two.leave;
      var absent = one.absent + two.absent;
      var total = one.total + two.total;
      var unchecked = Math.max(0, scheduledTotal - total);
      var attendancePct = total > 0
        ? (scheduledTotal > 0 ? Math.round(present * 10000 / scheduledTotal) / 100 : Math.round(present * 10000 / total) / 100)
        : '';
      return {
        student_id: student.student_id, seq_no: student.seq_no, student_code: student.student_code || '', full_name: student.full_name || '',
        term1: one, term2: two,
        present: present, leave: leave, absent: absent, total: total,
        scheduled: scheduledTotal, unchecked: unchecked, attendance_pct: attendancePct
      };
    });
    if (typeof inspectSubjectAttendanceAnomalies_ === 'function') {
      var combinedSessions = {};
      ['1', '2'].forEach(function(sem) {
        (attendance_terms[sem].sessions || []).forEach(function(item) {
          combinedSessions[item.date + '|' + item.period] = true;
        });
      });
      var auditRanges = [];
      [termOne, termTwo].forEach(function(t) {
        if (t && t.configured && t.start_date && t.end_date) {
          auditRanges.push({
            semester: t.semester,
            start_date: formatDateISO(t.start_date),
            end_date: formatDateISO(t.end_date)
          });
        }
      });
      attendance_audit = inspectSubjectAttendanceAnomalies_(
        allAttendance, subject_id, studentMapForAudit, combinedSessions, auditRanges, reportYear
      );
    }
    // Keep legacy fields for older consumers, bound to the globally selected term.
    var selected = attendance_terms[String((d.school_info || {}).semester || '1')] || attendance_terms['1'];
    attendance_sessions = selected.sessions;
    attendance_holiday_notes = selected.holiday_notes;
    attendance_students = selected.students;
  } else if (typeof inspectSubjectAttendanceAnomalies_ === 'function') {
    var secAuditRanges = [];
    if (attendanceCalendar.length) {
      secAuditRanges.push({
        semester: String(scheduleTerm.semester || ''),
        start_date: attendanceCalendar[0].date,
        end_date: attendanceCalendar[attendanceCalendar.length - 1].date
      });
    }
    var secSessionSet = {};
    Object.keys(attendanceCalendarSet).forEach(function(key) { secSessionSet[key] = true; });
    attendance_audit = inspectSubjectAttendanceAnomalies_(
      allAttendance, subject_id, studentMapForAudit, secSessionSet, secAuditRanges, reportYear
    );
  }

  var charMap = {};
  dbGetAll('Characteristics').forEach(function(row) {
    if (row.subject_id !== subject_id || !studentSet[row.student_id]) return;
    charMap[row.student_id] = reportPickFields(row, ['t1','t2','t3','t4','t5','t6','t7','t8','total','label']);
  });
  var characteristics_students = students.map(function(student) {
    var row = charMap[student.student_id] || {};
    row.student_id = student.student_id;
    row.seq_no = student.seq_no;
    row.student_code = student.student_code || '';
    row.full_name = student.full_name || '';
    return row;
  });

  var rtwFields = ['r1','r2','r3','t1','t2','t3','t4','w1','w2','w3','total','label'];
  var rtwMap = {};
  dbGetAll('ReadThinkWrite').forEach(function(row) {
    if (row.subject_id !== subject_id || !studentSet[row.student_id]) return;
    rtwMap[row.student_id] = reportPickFields(row, rtwFields);
  });
  var readthinkwrite_students = students.map(function(student) {
    var row = rtwMap[student.student_id] || {};
    row.student_id = student.student_id;
    row.seq_no = student.seq_no;
    row.student_code = student.student_code || '';
    row.full_name = student.full_name || '';
    return row;
  });

  var weights = dbFindOne('SubjectWeights', 'subject_id', subject_id) || {};
  d.students = students;
  d.indicators = indicators;
  d.weights = weights;
  d.summative_score_maxes = typeof getSummativeScoreMaxesFromWeights_ === 'function' ? getSummativeScoreMaxesFromWeights_(weights) : null;
  d.formative_students = formative_students;
  d.summative_students = summative_students;
  d.attendance_sessions = attendance_sessions;
  d.attendance_holiday_notes = attendance_holiday_notes;
  d.attendance_students = attendance_students;
  d.attendance_terms = attendance_terms;
  d.attendance_annual_summary = attendance_annual_summary;
  d.attendance_audit = attendance_audit;
  d.characteristics_students = characteristics_students;
  d.readthinkwrite_students = readthinkwrite_students;
  d.report_generated_at = new Date().toISOString();
  return d;
}

function reportValueOrBlank(value) {
  return value === null || value === undefined ? '' : value;
}

function summarizeReportAttendanceRows_(rows, subjectId, studentSet, sessionSet, yearDateSet) {
  var totals = {};
  var byStudent = {};
  var seenKeys = {};
  Object.keys(studentSet).forEach(function(studentId) {
    totals[studentId] = { present: 0, leave: 0, absent: 0, total: 0 };
    byStudent[studentId] = {};
  });
  rows.forEach(function(row) {
    var studentId = String(row.student_id);
    var period = Number(row.period);
    if (String(row.subject_id) !== String(subjectId) || !studentSet[studentId] ||
        !Number.isSafeInteger(period) || period < 1) return;
    var status = reportNormalizeAttendanceStatus(row.status);
    if (['/', 'ล', 'ข'].indexOf(status) === -1) return;
    var dateStr = reportNormalizeAttendanceDate(row.date);
    if (yearDateSet && !yearDateSet[dateStr]) return;
    var key = dateStr + '|' + period;
    if (!sessionSet || !sessionSet[key]) return;
    var dedupeKey = studentId + '|' + key;
    if (seenKeys[dedupeKey]) return;
    seenKeys[dedupeKey] = true;
    var bucket = totals[studentId];
    if (status === '/') bucket.present++;
    else if (status === 'ล') bucket.leave++;
    else if (status === 'ข') bucket.absent++;
    bucket.total = bucket.present + bucket.leave + bucket.absent;
    byStudent[studentId][key] = status;
  });
  return { totals: totals, by_student: byStudent };
}

function getReportAttendanceHolidayNotes(attendanceDates) {
  var dates = attendanceDates || [];
  if (!dates.length) return [];
  try { ensureHolidaysSchema(); } catch (e) { return []; }

  var reportStart = dates[0];
  var reportEnd = dates[dates.length - 1];
  return dbGetAll('Holidays').map(function(row) {
    var start = normalizeSchoolDateValue(row.start_date);
    var end = normalizeSchoolDateValue(row.end_date) || start;
    if (!start || !end) return null;
    if (end < reportStart || start > reportEnd) return null;
    return {
      start_date: start,
      end_date: end,
      name: String(row.name || '').trim(),
      description: String(row.description || '').trim(),
      type: String(row.type || '').trim()
    };
  }).filter(function(row) {
    return row && (row.name || row.description);
  }).sort(function(a, b) {
    return String(a.start_date || '').localeCompare(String(b.start_date || ''));
  });
}

function getHomeroomTeacherIds(row) {
  if (typeof parseHomeroomTeacherIds === 'function') {
    return parseHomeroomTeacherIds(row.homeroom_teacher_user_ids, row.homeroom_teacher_user_id);
  }
  var ids = [];
  try { ids = JSON.parse(row.homeroom_teacher_user_ids || '[]'); } catch(e) {}
  if ((!ids || !ids.length) && row.homeroom_teacher_user_id) ids = [row.homeroom_teacher_user_id];
  return (ids || []).map(function(id) { return String(id || '').trim(); }).filter(String);
}

function getHomeroomTeacherNames(row) {
  return getHomeroomTeacherIds(row).map(function(id) {
    var user = dbFindOne('Users', 'user_id', id);
    return user ? user.full_name || id : id;
  }).filter(String);
}

function reportNormalizeAttendanceDate(value) {
  var iso = normalizeISODate(value);
  if (iso) return iso;
  var parsed = new Date(value);
  return parsed && !isNaN(parsed.getTime()) ? formatDateISO(parsed) : '';
}

function reportNormalizeAttendanceStatus(value) {
  var status = String(value || '').trim();
  if (status === '✓' || status === '✔' || status === 'มา' || status === 'มาเรียน') return '/';
  if (status === 'ลา') return 'ล';
  if (status === 'ขาด') return 'ข';
  return status;
}

function reportPickFields(row, fields) {
  var picked = {};
  fields.forEach(function(field) {
    picked[field] = reportValueOrBlank(row[field]);
  });
  return picked;
}

// US-014: Export cover report as PDF.
// Builds a temporary Google Spreadsheet that mirrors the ปก layout,
// exports it as PDF (A4 portrait), returns base64 so the client can
// trigger a browser download.  The temp sheet is deleted after export.
function serverExportReportPdf(token, class_id, subject_id) {
  var session = getSession(token);
  if (!session) throw new Error('กรุณาเข้าสู่ระบบ');

  // Reuse getReportData to gather everything
  var d = getReportData(token, class_id, subject_id);

  var cls    = d.class_info    || {};
  var subj   = d.subject_info  || {};
  var school = d.school_info   || {};

  // Create a temporary spreadsheet
  var tmpSs = SpreadsheetApp.create('_popo_pdf_tmp_' + class_id + '_' + subject_id);
  var sheet  = tmpSs.getActiveSheet();
  sheet.setName('ปก');

  // --- Build the cover sheet ---
  var rows = [];
  rows.push([d.curriculum_data ? 'แบบบันทึกผลการพัฒนาคุณภาพผู้เรียนประจำรายวิชา' : 'รายงานผลการเรียน', '', '', '']);
  rows.push(['โรงเรียน', school.school_name || '-', 'ปีการศึกษา', school.academic_year || '-']);
  rows.push(['อำเภอ', school.district   || '-', 'จังหวัด',   school.province    || '-']);
  rows.push(['ที่อยู่', school.school_address || '-', 'เขตพื้นที่', school.education_area || '-']);
  rows.push(['โทรศัพท์', school.phone_number || '-', 'ภาคเรียน', school.semester || '-']);
  rows.push(['ชั้น',  fmtClassLabel(cls.level, cls.section), 'รหัสวิชา', subj.subject_code || '-']);
  rows.push(['เวลาเรียน (ชม./ปี)', subj.hours_per_year || '-', '', '']);
  rows.push(['ครูผู้สอน', d.teacher_name || '-', 'ครูประจำชั้น', d.homeroom_teacher_name || '-']);
  rows.push(['หัวหน้างานวัดผล', school.measurement_head_name || '-', 'หัวหน้างานวิชาการ', school.academic_head_name || '-']);
  rows.push(['ผู้อำนวยการ', school.director_name || '-', '', '']);
  rows.push(['จำนวนนักเรียน', d.total_students, '', '']);
  rows.push(['', '', '', '']);

  // Grade distribution table header
  rows.push([d.curriculum_data ? 'ผลการประเมินระดับความสามารถ' : 'ผลการเรียน (คะแนน)', '', '', '']);
  rows.push([d.curriculum_data ? 'ระดับความสามารถ' : 'ผลการเรียน', 'จำนวนนักเรียน', 'ร้อยละ', '']);
  (d.curriculum_data ? d.ability_dist : d.grade_dist || []).forEach(function(row) {
    rows.push([String(d.curriculum_data ? row.label : row.grade), row.count, row.pct + '%', '']);
  });
  rows.push(['', '', '', '']);

  // กิจกรรมพัฒนาผู้เรียน
  rows.push(['กิจกรรมพัฒนาผู้เรียน', '', '', '']);
  rows.push(['ผล', 'จำนวน', '', '']);
  var devCounts = d.dev_counts || {};
  ['ผ่าน', 'ไม่ผ่าน', 'ร', 'มส'].forEach(function(k) {
    rows.push([k, devCounts[k] || 0, '', '']);
  });
  rows.push(['', '', '', '']);

  // Characteristics distribution
  rows.push(['คุณลักษณะอันพึงประสงค์', '', '', '']);
  rows.push(['ระดับคุณภาพ', 'จำนวนนักเรียน', 'ร้อยละ', '']);
  (d.char_dist || []).forEach(function(row) {
    rows.push([row.label, row.count, row.pct + '%', '']);
  });
  rows.push(['', '', '', '']);

  // Read-Think-Write distribution
  rows.push(['การอ่าน คิดวิเคราะห์ และเขียน', '', '', '']);
  rows.push(['ระดับคุณภาพ', 'จำนวนนักเรียน', 'ร้อยละ', '']);
  (d.rtw_dist || []).forEach(function(row) {
    rows.push([row.label, row.count, row.pct + '%', '']);
  });

  // Write all rows at once
  if (rows.length > 0) {
    sheet.getRange(1, 1, rows.length, 4).setValues(rows);
  }

  // Basic formatting: bold title and section headers
  sheet.getRange('A1').setFontWeight('bold').setFontSize(14);
  sheet.setColumnWidth(1, 180);
  sheet.setColumnWidth(2, 140);
  sheet.setColumnWidth(3, 140);
  sheet.setColumnWidth(4, 140);

  // Export as PDF
  var fileId  = tmpSs.getId();
  var pdfBlob = DriveApp.getFileById(fileId).getAs('application/pdf');
  pdfBlob.setName('pp5_report_book_' + (cls.level || '') + '_' + (subj.subject_code || '') + '.pdf');

  var base64 = Utilities.base64Encode(pdfBlob.getBytes());

  // Clean up the temporary spreadsheet
  DriveApp.getFileById(fileId).setTrashed(true);

  return {
    ok: true,
    base64: base64,
    filename: 'pp5_report_book_' + (cls.level || cls.class_id || class_id) + '_' + (subj.subject_code || subject_id) + '.pdf'
  };
}

// Save กิจกรรมพัฒนาผู้เรียน results for the report page.
// rows: array of { student_id, result }
function serverSaveDevActivity(token, class_id, subject_id, rows) {
  var session = requireSession_(token);
  requireSubjectAccess_(session, class_id, subject_id);

  if (!rows || rows.length === 0) return { ok: true };
  validateRowsBelongToClass_(rows, class_id);

  var allowedResults = { '': true, 'ผ่าน': true, 'ไม่ผ่าน': true };
  var now = new Date().toISOString();
  var upsertRows = rows.map(function(row) {
    var result = String(row.result || '');
    if (!allowedResults[result]) throw new Error('ผลกิจกรรมพัฒนาผู้เรียนไม่ถูกต้อง');
    return {
      student_id: String(row.student_id),
      class_id: String(class_id),
      subject_id: String(subject_id),
      result: result,
      updated_by: session.user_id,
      updated_at: now
    };
  });
  dbBatchUpsertRows_('DevActivity', ['student_id', 'subject_id'], upsertRows, 'id', 'dev');

  appendAuditLog(session.user_id, 'DevActivity', subject_id, null,
    { class_id: class_id, subject_id: subject_id, rows_saved: rows.length });

  return { ok: true };
}

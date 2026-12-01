(() => {
  const readJson = (key, fallback) => {
    try {
      const value = window.localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch {
      return fallback;
    }
  };

  const writeJson = (key, value) => {
    window.localStorage.setItem(key, JSON.stringify(value));
  };

  window.ChironSync = Object.freeze({
    async isDaemonAvailable() {
      return false;
    },

    async load(lessonPath) {
      const annotations = readJson(`chiron_anno_${lessonPath}`, []);
      return Array.isArray(annotations) ? annotations : [];
    },

    async save(lessonPath, annotations) {
      writeJson(`chiron_anno_${lessonPath}`, annotations);
      window.dispatchEvent(
        new CustomEvent("chiron:saved", {
          detail: { daemon: false, count: annotations.length },
        }),
      );
      return { success: true, daemon: false, count: annotations.length };
    },

    async loadCourseMarkers(courseId) {
      const markers = readJson(`chiron_markers_${courseId}`, null);
      return markers && typeof markers === "object"
        ? markers
        : { course: courseId, bookmark: null, favourites: [], importants: [] };
    },

    async saveCourseMarkers(courseId, markers) {
      const value = {
        course: courseId,
        updated_at: new Date().toISOString(),
        bookmark: markers.bookmark || null,
        favourites: Array.isArray(markers.favourites) ? markers.favourites : [],
        importants: Array.isArray(markers.importants) ? markers.importants : [],
      };
      writeJson(`chiron_markers_${courseId}`, value);
      window.dispatchEvent(
        new CustomEvent("chiron:markers-updated", {
          detail: { courseId, markers: value },
        }),
      );
      return { success: true, daemon: false };
    },

    exportToFile(lessonPath, annotations) {
      const filename = lessonPath.split("/").pop().replace(/\.html$/, ".notes.json");
      const blob = new Blob(
        [
          JSON.stringify(
            {
              version: "1.0",
              lesson: lessonPath,
              updated_at: new Date().toISOString(),
              total_annotations: annotations.length,
              annotations,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    },
  });
})();

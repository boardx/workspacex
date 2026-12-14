/* AIDT Unified Local Kokoro Neural TTS (Multi-Speaker + Persistent Daemon Mode).
 * CLI mode:    aidt-kokoro <out.wav> <speed> <sid>   (reads UTF-8 text from stdin)
 * Daemon mode: aidt-kokoro --daemon
 *   Reads lines on stdin:  <sid>\t<speed>\t<out.wav>\t<text>\n
 *   Writes lines on stdout: OK\n  or  ERR\n
 */
#include <sherpa-onnx/c-api/c-api.h>

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int synth_one(const SherpaOnnxOfflineTts *tts, int sid, float speed,
                     const char *out_path, const char *text) {
  if (!text || !*text || !out_path || !*out_path) return 0;
  if (!isfinite(speed) || speed < 0.7f || speed > 1.4f) speed = 1.0f;
  if (sid < 0 || sid > 102) sid = 58;
  SherpaOnnxGenerationConfig cfg = {
      .silence_scale = 0.22f,
      .speed = speed,
      .sid = sid,
  };
  const SherpaOnnxGeneratedAudio *audio =
      SherpaOnnxOfflineTtsGenerateWithConfig(tts, text, &cfg, NULL, NULL);
  int ok = audio && audio->n > 0 &&
           SherpaOnnxWriteWave(audio->samples, audio->n, audio->sample_rate, out_path);
  if (audio) SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio);
  return ok;
}

int main(int argc, char **argv) {
  int daemon = (argc == 2 && strcmp(argv[1], "--daemon") == 0);
  if (!daemon && argc < 3) return 2;

  SherpaOnnxOfflineTtsConfig model = {0};
  model.model.kokoro.model = "model/model.int8.onnx";
  model.model.kokoro.voices = "model/voices.bin";
  model.model.kokoro.tokens = "model/tokens.txt";
  model.model.kokoro.lexicon = "model/lexicon-us-en.txt,model/lexicon-zh.txt";
  model.rule_fsts = "model/date-zh.fst,model/number-zh.fst";
  model.model.provider = "cpu";
  model.model.num_threads = 4;
  model.max_num_sentences = 1;

  const SherpaOnnxOfflineTts *tts = SherpaOnnxCreateOfflineTts(&model);
  if (!tts) return 3;

  if (daemon) {
    fprintf(stdout, "READY\n");
    fflush(stdout);
    char line[32768];
    while (fgets(line, sizeof(line), stdin)) {
      size_t len = strlen(line);
      while (len > 0 && (line[len - 1] == '\n' || line[len - 1] == '\r')) {
        line[--len] = '\0';
      }
      if (len == 0) continue;
      char *t1 = strchr(line, '\t');
      if (!t1) { fprintf(stdout, "ERR\n"); fflush(stdout); continue; }
      *t1++ = '\0';
      char *t2 = strchr(t1, '\t');
      if (!t2) { fprintf(stdout, "ERR\n"); fflush(stdout); continue; }
      *t2++ = '\0';
      char *t3 = strchr(t2, '\t');
      if (!t3) { fprintf(stdout, "ERR\n"); fflush(stdout); continue; }
      *t3++ = '\0';
      int sid = atoi(line);
      float speed = strtof(t1, NULL);
      int ok = synth_one(tts, sid, speed, t2, t3);
      fprintf(stdout, "%s\n", ok ? "OK" : "ERR");
      fflush(stdout);
    }
    SherpaOnnxDestroyOfflineTts(tts);
    return 0;
  }

  float speed = strtof(argv[2], NULL);
  int sid = (argc >= 4) ? atoi(argv[3]) : 58;
  char text[16385];
  size_t n = fread(text, 1, sizeof(text) - 1, stdin);
  if (ferror(stdin) || n == 0) {
    SherpaOnnxDestroyOfflineTts(tts);
    return 2;
  }
  text[n] = '\0';
  int ok = synth_one(tts, sid, speed, argv[1], text);
  SherpaOnnxDestroyOfflineTts(tts);
  return ok ? 0 : 4;
}

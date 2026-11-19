# GD Fitness AI

Jurnal personal de antrenament, nutriție și progres, cu asistent conversațional, documente cu citări și inferență privată prin Ollama. Aplicația este destinată unui singur proprietar.

## Pornire locală

```sh
docker compose build app
docker compose run --rm --no-deps app python -m app.admin init
docker compose --profile local up -d
```

Deschide http://localhost:8000. Prima pornire descarcă modelul configurat. Vezi instalarea, manualul și rezultatele verificărilor în directorul docs.


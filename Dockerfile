FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1 GD_DATA_DIR=/var/lib/gdfitness OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
RUN groupadd --gid 10001 fitness && useradd --uid 10001 --gid fitness --create-home fitness && mkdir -p /var/lib/gdfitness /srv/gd && chown -R fitness:fitness /var/lib/gdfitness /srv/gd
WORKDIR /srv/gd
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY --chown=fitness:fitness app app
COPY --chown=fitness:fitness knowledge knowledge
COPY --chown=fitness:fitness licenses licenses
USER fitness
EXPOSE 8000
CMD ["sh","-c","umask 077 && exec uvicorn app.main:app --host 0.0.0.0 --port \"$PORT\" --workers 1 --no-access-log"]
ENV PORT=8000

